import { build } from 'esbuild';
import { root, mkdir, type Options } from './common.ts';
import { safeMedia } from './render.ts';
import { mix } from './audio.ts';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Plan } from './plan.ts';
export async function preview(plan: Plan, dir: string, stem: string, opts: Options) {
  // A new capture must never inherit media, logos or narration from a previous review.
  const dest = fs.existsSync(stem + '.preview')
    ? fs.mkdtempSync(stem + '.preview-')
    : mkdir(stem + '.preview');
  const full = mkdir(path.join(dest, 'full')),
    proxy = mkdir(path.join(dest, 'proxy'));
  const list = opts.editor?.tl.frames || plan.frames;
  const files = Array.from(new Set<string>(list.map((f: { file: string }) => f.file).filter(Boolean)));
  const work = async () => {
    while (files.length) {
      const file = files.pop()!,
        src = safeMedia(dir, file);
      const hd = path.join(full, file),
        sd = path.join(proxy, file);
      const temp = hd + '.new';
      try {
        fs.linkSync(src, temp);
      } catch {
        fs.copyFileSync(src, temp);
      }
      fs.renameSync(temp, hd);
      const scaled = sharp(src).resize({ width: 880, withoutEnlargement: true });
      await (
        file.endsWith('.png') ? scaled.png({ compressionLevel: 1 }) : scaled.jpeg({ quality: 85 })
      ).toFile(sd);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  const audio = opts.music || opts.polish || opts.sfx || opts.voice ? 'audio.wav' : '';
  if (audio) {
    mix(plan, opts, path.join(full, audio));
    fs.copyFileSync(path.join(full, audio), path.join(proxy, audio));
  }
  if (opts.logo) {
    await sharp(opts.logo)
      .resize({ height: 320, withoutEnlargement: true })
      .png()
      .toFile(path.join(full, 'logo.png'));
    fs.copyFileSync(path.join(full, 'logo.png'), path.join(proxy, 'logo.png'));
  }
  const { outputFiles } = await build({
    entryPoints: [path.join(root, 'v2/Player.tsx')],
    write: false,
    bundle: true,
    platform: 'browser',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const model = JSON.stringify({
    plan,
    editor: opts.editor,
    audio,
    logo: opts.logo ? 'logo.png' : '',
  }).replaceAll('<', '\\u003c');
  const html =
    '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Walkthrough · 本地预览</title>' +
    '<style>body{background:#101214;color:#ecedef;margin:auto;font:15px system-ui}main{max-width:1120px;margin:auto;padding:2vw}nav,section,header,.stage{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:16px auto}.stage{justify-content:center;background:#090a0c;border-radius:14px;overflow:hidden}header{font-size:21px}span{color:#b0bbc5;margin-left:auto;font:14px ui-monospace}input,select{background:#101214;color:inherit;font:inherit;border:1px solid #4a535d;border-radius:7px;padding:9px;max-width:100%}label{display:flex;align-items:center;gap:6px}button:disabled{opacity:.5}button{font:inherit;background:#252832;border:0;color:#eee;border-radius:10px;padding:10px;cursor:pointer}button:hover{background:#394054}button[aria-pressed=true]{color:#82ecdf;background:#17473f}p{color:#ffc589;font-size:14px}small{color:#abb6bd}</style>' +
    '<div id="root"></div><script>window.walkthrough=' +
    model +
    '</script><script>' +
    outputFiles[0].text.replaceAll('</script', '<\\/script') +
    '</script></html>';
  fs.writeFileSync(path.join(dest, 'index.html'), html);
  return path.join(dest, 'index.html');
}
