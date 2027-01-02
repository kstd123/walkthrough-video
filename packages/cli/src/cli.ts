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
const help = `walkthrough-video — local web and mobile demos
  For mobile tutorials, the host agent turns the request into a source-bound component graph.
  walkthrough studio inspect tutorial "TASK" --repo DIR --platform ios|android [--terms "label, symbol"]
  walkthrough studio [inspect|plan] tutorial "TASK" (--repo DIR [--head REF] | --source PATH)
       [--base REF | --staged | --working] [--platform ios|android] [--recipe FILE] [--out DIR]
  walkthrough studio [inspect|plan] --repo DIR (--base REF [--head REF] | --staged | --working)
    [--entry FILE] [--platform ios|android|both] [--task TEXT] [--diff-hash HASH]
    [--pick CANDIDATE | --direction JSON] [--out DIR]
  walkthrough studio [plan] --source FILE|--scene JSON [--platform ios|android|both] [--out DIR]
    Build iOS or Android UI scenes from source. No app launch or device capture.
    Use inspect to find actions and source references. Use plan to check the selected flow.
  walkthrough mobile doctor [--platform ios|android] [--physical]
  walkthrough mobile plan --platform ios|android [--repo DIR --base REF] [--task TEXT] [--out DIR]
  walkthrough mobile run --platform ios|android --app ID --device ID --out DIR
    [--plan FILE | --target id:NAME --expect text:RESULT | --task TEXT | --repo DIR --working]
    [--diff-hash HASH] [--confirm-device ID [--team TEAM --runner BUNDLE_ID]]
  walkthrough demo [--mode standard] [--sfx] [--aspect 16:9,9:16] [--out DIR]
  walkthrough produce URL [--focus VISIBLE_LABEL] [--lang en,zh-CN,ja,de] [--voice] --out NEW_DIR
  walkthrough produce edit TIMELINE [--script TRANSLATION_PACKET] --out NEW_DIR
    --neural-url http://127.0.0.1:PORT/v1/audio/speech [--voice-model MODEL] [--voice-name NAME]
  walkthrough https://example.org [--plan-only] [--out DIR]
  walkthrough direct inspect [PLAN] --url URL --task SENTENCE --out NEW_DIR
  walkthrough direct film PLAN --observed observation.json --url URL --task SENTENCE --out NEW_DIR
    Agent-directed browser actions. Optional --local-peer http://127.0.0.1:PORT for a disposable local sync service.
    Pin native receivers with --ios-device ID --ios-app ID or --android-device ID --android-app ID.
  walkthrough auto --url URL [--task "Create a task, then search for it"] [--plan-only]
    Without a task, inspect a public page and verify a read-only walkthrough in an isolated browser.
    --plan-only observes without clicking or typing. See url-plan.json for candidate controls.
  walkthrough run FILE | record FILE | rerun FILE | launch --url URL --repo DIR
  walkthrough preview FILE | edit FILE [--changes FILE] | render --capture DIR
  walkthrough setup | doctor | authorize | templates | explore --url URL | strings | mcp
  --locale en|zh-CN|ja|de  Generated captions, automatic task input and Studio labels
  --lang en,de --translations FILE   Caption variants of the same captured pixels
  --jobs 1|2   Bound concurrent export stages for multiple variants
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
