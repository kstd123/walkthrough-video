import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { mkdir, type Options } from './common.ts';
import { logoBytes, safeMedia } from './media.ts';
import { mix } from './audio.ts';
import { PLAYER_JS } from './embedded.ts';
import type { Plan } from './plan.ts';
import type { EditorModel } from './editor.ts';

// No external resources, filesystem URLs or executable user strings. The only
// authorised script is our bundled player. Each JPEG is an inert data block,
// decoded on demand so a long recording doesn't turn into one huge JS string.
export async function preview(plan: Plan, dir: string, stem: string, opts: Options) {
  const editor: EditorModel | undefined = opts.editor;
  const names = new Set(
    [...plan.frames, ...(editor?.tl.frames || [])].map((f) => f.file).filter(Boolean),
  );
  const files = [...names].map((name) => ({ name, src: safeMedia(dir, name) }));
  const dest = fs.existsSync(stem + '.preview')
    ? fs.mkdtempSync(stem + '.preview-')
    : mkdir(stem + '.preview');
  const temp = path.join(dest, 'index.html.tmp');
  const html = path.join(dest, 'index.html');
  const audioFile = path.join(dest, 'mix.wav');
  const player = PLAYER_JS.replace(/<\/script/gi, '<\\/script').replace(/\r\n?/g, '\n');
  const hash = createHash('sha256').update(player).digest('base64');
  const policy =
    "default-src 'none'; base-uri 'none'; form-action 'none'; " +
    "style-src 'unsafe-inline'; img-src blob: data:; font-src data:; media-src blob:; script-src 'sha256-" +
    hash +
    "'";
  const audio = Boolean(opts['audio-file'] || opts.sfx || opts.voice || opts.polish);
  const model = JSON.stringify({ plan, editor, audio, logo: !!opts.logo }).replaceAll(
    '<',
    '\\u003c',
  );
  const fd = fs.openSync(temp, 'wx', 0o600);
  const write = (s: string) => fs.writeFileSync(fd, s);
  const asset = (key: string, bytes: Buffer) => {
    write('<script type="application/octet-stream" id="' + key + '">');
    write(bytes.toString('base64'));
    write('</script>');
  };
  try {
    try {
      write(
        '<!doctype html><html><head><meta charset="utf-8">' +
          '<meta http-equiv="Content-Security-Policy" content="' +
          policy +
          '">' +
          '<meta name="viewport" content="width=device-width, initial-scale=1">' +
          '<title>Walkthrough</title></head><body><main></main>' +
          '<script type="application/json" id="model">' +
          model +
          '</script>',
      );
      if (audio) {
        mix(plan, opts, audioFile);
        asset('audio', fs.readFileSync(audioFile));
      }
      if (opts.logo) asset('logo', logoBytes(opts.logo));
      for (const { name, src } of files) asset('frame-' + name, await fs.promises.readFile(src));
      write('<script>' + player + '</script></body></html>');
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, html);
    return html;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC')
      throw Error('Not enough space for the offline preview. Free space or use --no-preview.');
    throw error;
  } finally {
    fs.rmSync(audioFile, { force: true });
    fs.rmSync(temp, { force: true });
  }
}
