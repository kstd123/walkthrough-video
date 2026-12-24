import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sha = /^[0-9a-f]{40}$/;
const uiSource = /\.(?:html?|jsx|tsx|vue|svelte|m?js|cjs|ts)$/i;
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const inside = (parent, file) => {
  const suffix = path.relative(parent, file);
  return !path.isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + path.sep);
};

export function previewUrl(value) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}(\/[^?#\\\s]*)?$/.test(value))
    throw Error('Set url to a trusted HTTP preview on 127.0.0.1 with an explicit port.');
  const url = new URL(value);
  if (Number(url.port) < 1024 || url.pathname.startsWith('//')) throw Error('Invalid loopback URL.');
  return url;
}

export function plan(env, event) {
  const demo = env.WV_DEMO === 'true';
  if (demo) {
    if (
      !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) ||
      env.WV_URL ||
      !sha.test(env.GITHUB_SHA)
    )
      throw Error('The bundled demo is only available on push or manual runs.');
    return { demo, head: env.GITHUB_SHA };
  }
  if (env.GITHUB_EVENT_NAME !== 'pull_request')
    throw Error('Only read-only pull_request jobs may record a preview.');
  const pr = event.pull_request;
  if (
    !pr ||
    pr.state !== 'open' ||
    pr.draft ||
    pr.base?.repo?.full_name !== env.GITHUB_REPOSITORY ||
    pr.head?.repo?.full_name !== env.GITHUB_REPOSITORY
  )
    return null;
  if (!sha.test(pr.base.sha) || !sha.test(pr.head.sha)) throw Error('Missing PR commits.');
  const trusted = env.WV_TRUSTED_JS === 'true';
  if (trusted && !env.WV_URL) throw Error('Scripts require a separately provisioned, trusted preview.');
  return {
    demo,
    base: pr.base.sha,
    head: pr.head.sha,
    url: env.WV_URL ? previewUrl(env.WV_URL) : null,
    trusted,
  };
}

// No GitHub token, runner control files, repository NODE_OPTIONS or credentials in child processes.
function childEnv() {
  const out = { CI: 'true' };
  for (const key of [
    'PATH',
    'HOME',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SystemRoot',
    'LOCALAPPDATA',
    'WV_BROWSER_PATH',
    'WV_CHANNEL',
  ]) {
    if (process.env[key]) out[key] = process.env[key];
  }
  return out;
}

function git(workspace, ...args) {
  const result = spawnSync('git', ['-C', workspace, ...args], {
    env: childEnv(),
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
    timeout: 30000,
  });
  if (result.status !== 0)
    throw Error('Could not inspect the exact PR range. Fetch both commits with fetch-depth: 0.');
  return result.stdout;
}

export function diffRange(workspace, job) {
  if (git(workspace, 'rev-parse', 'HEAD').trim() !== job.head)
    throw Error('Check out the PR head SHA first.');
  const start = git(workspace, 'merge-base', job.base, job.head).trim();
  if (!sha.test(start)) throw Error('Could not find the merge base.');
  const range = start + '..' + job.head;
  const stats = git(
    workspace,
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--numstat',
    '-z',
    range,
    '--',
  );
  let additions = false,
    lines = 0;
  for (const row of stats.split('\0').filter(Boolean)) {
    const [plus, minus, ...file] = row.split('\t');
    if (Number(plus) > 0 && uiSource.test(file.join('\t'))) additions = true;
    lines += (Number(plus) || 0) + (Number(minus) || 0);
  }
  return additions && lines <= 20000 ? range : null;
}

// Without a separate preview, expose just a single committed HTML blob. Do not
// follow links, serve the working tree, load PR scripts or read arbitrary file paths.
export async function staticPreview(workspace, head) {
  if (!sha.test(head)) throw Error('Expected a commit SHA.');
  const match = /^100(?:644|755) blob [0-9a-f]+\s+(\d+)\tindex\.html$/.exec(
    git(workspace, 'ls-tree', '-l', head, '--', 'index.html').trim(),
  );
  if (!match || !Number(match[1]) || Number(match[1]) > 1_000_000) return null;
  const html = git(workspace, 'cat-file', 'blob', head + ':index.html');
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/') return res.writeHead(404).end();
    res
      .writeHead(200, {
        'content-type': 'text/html;charset=utf-8',
        'content-security-policy': "script-src 'none'",
      })
      .end(html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = previewUrl('http://127.0.0.1:' + server.address().port);
  return {
    url,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

export function hasMatch(board, job) {
  const change = board?._launch;
  const steps = board?.steps;
  return (
    board?.url === job.url.href &&
    !board.serve &&
    change?.range === job.range &&
    change.hero?.danger === false &&
    !change.route &&
    ['button', 'tab', 'input'].includes(change.hero.kind) &&
    Array.isArray(steps) &&
    steps.every((s) => ['caption', 'wait', 'hover'].includes(s.action)) &&
    steps.some((s) => s.action === 'hover' && s.target === change.hero.selector)
  );
}

export function stage(folder, dest) {
  const report = json(path.join(folder, 'render-report.json'));
  const [item] = report.renders || [];
  if (
    report.version !== 3 ||
    report.engine !== 'canvas-webcodecs' ||
    report.mode !== 'standard' ||
    report.renders.length !== 1 ||
    !(item?.output?.decodedFrames > 0)
  )
    throw Error('Missing decoded V3 output.');
  if (item.qa?.status !== 'checked') return false;
  for (const [src, name] of [
    [item.file, 'video.webm'],
    [item.poster, 'poster.png'],
  ]) {
    if (
      !path.isAbsolute(src) ||
      path.extname(src) !== path.extname(name) ||
      !inside(fs.realpathSync(folder), fs.realpathSync(src))
    )
      throw Error('Unexpected output path.');
    const stat = fs.lstatSync(src);
    if (!stat.isFile() || !stat.size || stat.nlink !== 1) throw Error('Invalid output.');
    fs.copyFileSync(src, path.join(dest, name), fs.constants.COPYFILE_EXCL);
  }
  return true;
}

async function command(bin, args, env, cwd, label) {
  // CLI output can contain text from the PR or the preview page. Never relay it to the runner.
  try {
    await promisify(execFile)(bin, args, { cwd, env, timeout: 15 * 60000, maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {
    throw Error(label + ' failed (' + (e.code || e.signal || 'unexpected exit') + ').');
  }
}

export async function render(job, workspace, out) {
  const env = { ...childEnv(), WV_OFFLINE: '1' };
  const args = job.demo
    ? ['demo']
    : [
        'launch',
        '--repo',
        workspace,
        '--diff',
        job.range,
        '--url',
        job.url.href,
        '--feature',
        'Interface update',
        '--title',
        'Pull request preview',
      ];
  if (!job.demo) {
    env.WV_LOCAL_ORIGIN = job.url.origin;
    env.WV_TRUSTED_JS = job.trusted ? '1' : '0';
  }
  await command(
    process.execPath,
    [
      path.join(root, 'packages/cli/dist/cli.mjs'),
      ...args,
      '--mode',
      'standard',
      '--fps',
      '30',
      '--format',
      'webm',
      '--sfx',
      '--no-preview',
      '--out',
      out,
    ],
    env,
    root,
    'Walkthrough capture',
  );
  return job.demo || hasMatch(json(path.join(out, 'storyboard.launch.json')), job);
}

function finish(env, message, output) {
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, '### Walkthrough video\n\n' + message + '\n');
  fs.appendFileSync(env.GITHUB_OUTPUT, 'ready=' + !!output + '\n' + (output || ''));
}

export async function run(env) {
  const job = plan(env, json(env.GITHUB_EVENT_PATH));
  if (!job) return finish(env, 'Skipped a draft, fork or closed pull request.');
  const workspace = fs.realpathSync(env.GITHUB_WORKSPACE);
  if (!job.demo) {
    if (inside(workspace, fs.realpathSync(root)))
      throw Error('Use the external action pinned to a reviewed commit.');
    job.range = diffRange(workspace, job);
    if (!job.range) return finish(env, 'No eligible UI additions, or the change exceeded the review limit.');
  }
  // Only the pinned action is installed. Neither npm nor the CLI runs in the checked-out PR.
  await command(
    'npm',
    ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    childEnv(),
    root,
    'Dependency installation',
  );
  await command('npm', ['run', 'build'], childEnv(), root, 'Walkthrough build');
  const temp = fs.realpathSync(env.RUNNER_TEMP || os.tmpdir());
  const out = fs.mkdtempSync(path.join(temp, 'wv-recording-'));
  const dest = fs.mkdtempSync(path.join(temp, 'wv-artifact-'));
  let ready = false,
    preview;
  try {
    if (!job.demo && !job.url) {
      preview = await staticPreview(workspace, job.head);
      if (!preview) return finish(env, 'No standalone index.html. Configure a trusted local preview URL.');
      job.url = preview.url;
    }
    if (!(await render(job, workspace, out)))
      return finish(env, 'No matching safe control was visible on the preview page.');
    if (!stage(out, dest)) return finish(env, 'Quality checks requested review. Nothing was uploaded.');
    finish(
      env,
      'Checked WebM and poster prepared for the workflow artifact.',
      'directory=' + dest + '\nname=walkthrough-' + job.head + '\n',
    );
    ready = true;
  } finally {
    preview?.close();
    fs.rmSync(out, { recursive: true, force: true });
    if (!ready) fs.rmSync(dest, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  try {
    await run(process.env);
  } catch (e) {
    console.error('Walkthrough action: ' + e.message.replace(/[\r\n]/g, ' '));
    process.exitCode = 1;
  }
}
