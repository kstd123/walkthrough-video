import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main, parse } from './main.ts';
import { browserInfo, withBrowserPool } from './browser.ts';
import { probeBrowser } from './render.ts';
import { read, root, native, status, save, mkdir } from './common.ts';
import { explore } from './explore.mjs';
import { checkPreviewFlags } from './safety.mjs';
import { mcp } from './mcp.ts';

process.umask(0o077);
const version = read(path.join(root, 'package.json')).version;
const help = `walkthrough-video — local web demos
  walkthrough demo [--mode standard] [--sfx] [--aspect 16:9,9:16] [--out DIR]
  walkthrough auto --url URL --task "Create a task, then search for it" [--plan-only]
  walkthrough run FILE | record FILE | rerun FILE | launch --url URL --repo DIR
  walkthrough preview FILE | edit FILE [--changes FILE] | render --capture DIR
  walkthrough setup | doctor | authorize | templates | explore --url URL | strings | mcp
  --mode auto|standard|native   --aspect 16:9|9:16|1:1   --quality 1080p|4k
  --format mp4|webm   --codec h264|hevc|vp9|av1   --hardware auto|required|off
  --template NAME --fps 30|60 --credit --no-preview --frames --webp --gif --max-size 5MB
  --sfx --no-sfx --voice --voice-name NAME --audio-file mono-48000.wav`;
async function start(args: string[]) {
  checkPreviewFlags(args);
  const [cmd] = args;
  if (!cmd || ['-h', '--help', 'help'].includes(cmd)) {
    console.log(help);
    return;
  }
  if (['--version', '-v'].includes(cmd)) {
    console.log(version);
    return;
  }
  if (cmd === 'mcp') return mcp(version);
  if (cmd === 'templates') {
    console.log(
      fs
        .readdirSync(path.join(root, 'templates'))
        .filter((n) => n.endsWith('.json'))
        .map((n) => n.slice(0, -5))
        .join('\n'),
    );
    return;
  }
  if (cmd === 'doctor' || cmd === 'setup') {
    if (cmd === 'doctor') process.env.WV_OFFLINE = '1';
    const info = browserInfo(),
      helper = status();
    const capabilities =
      cmd === 'setup' || info.browsers.length ? await withBrowserPool(probeBrowser) : undefined;
    console.log(
      JSON.stringify(
        {
          ...browserInfo(),
          version,
          standard: !!(capabilities?.mp4 || capabilities?.webm),
          native: helper,
          capabilities,
        },
        null,
        2,
      ),
    );
    if (!capabilities || (!capabilities.mp4 && !capabilities.webm)) process.exitCode = 1;
    return;
  }
  if (cmd === 'authorize') {
    if (!native || process.platform !== 'darwin') throw Error('Authorize requires a macOS native helper.');
    const r = spawnSync(native, ['authorize'], { stdio: 'inherit' });
    if (r.status !== 0) throw Error('Screen Recording permission unavailable');
    return;
  }
  if (cmd === 'strings') {
    const opts = parse(args);
    const doc = read(
      opts.capture ? path.join(opts.capture, 'timeline.json') : opts.storyboard || opts._[1],
    );
    const fields = [
      doc.meta || doc,
      doc.meta?.outro || doc.outro,
      ...(doc.steps || []),
      ...(doc.events || []),
    ];
    const texts = fields
      .flatMap((s) =>
        s
          ? [
              s.title,
              s.tagline,
              s.caption,
              s.headline,
              s.cta,
              s.subtitle,
              (s.type === 'caption' || s.action === 'caption') && s.text,
            ]
          : [],
      )
      .filter((s) => typeof s === 'string');
    console.log(
      JSON.stringify(
        Object.fromEntries(
          String(opts.lang || 'en,zh')
            .split(',')
            .map((l) => [l, Object.fromEntries(texts.map((s) => [s, '']))]),
        ),
        null,
        2,
      ),
    );
    return;
  }
  if (cmd === 'explore') {
    const o = parse(args);
    if (!o.url) throw Error('explore requires --url');
    const dest = path.resolve(o.out || 'storyboard.draft.json');
    if (fs.existsSync(dest)) throw Error('Choose a new path for the draft.');
    mkdir(path.dirname(dest));
    save(dest, await explore(o));
    console.log(dest);
    return;
  }
  await main(args);
}
start(process.argv.slice(2)).catch((e) => {
  console.error('[walkthrough]', process.env.WV_DEBUG ? e.stack : e.message);
  process.exitCode = 1;
});
