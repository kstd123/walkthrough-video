// diff_launch.mjs — "new button / new page -> feature launch", 100% local.
//
//   1. analyzeDiff():  read a local git diff (commit range, staged, working tree,
//      or a PR fetched with the local `gh` CLI) and extract UI additions:
//      new buttons / links / inputs / tabs / dialogs and new routes / pages.
//   2. buildLaunchStoryboard(): open the running app with Playwright, match the
//      detected additions against the live DOM, and write a short storyboard
//      focused on "What's new".
//   3. writeLaunchPack(): draft announcement copy (changelog, PR/release, X,
//      Xiaohongshu/WeChat, README) into local files. Nothing is ever posted.
//
// The orchestration (record + render) lives in cli.mjs (`launch` subcommand).
import { copy, resolveLocale } from './locale.ts';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sessionBrowser } from './browser.ts';
import { pickMode, status } from './native.ts';
import { captureLayout } from './record.ts';
import { assertLocalTarget, guardContext, localOptions } from './local-guard.ts';
import { ensureServer, stopServer } from './serve.mjs';

import { unsafeAction } from './safety.mjs';
export { DANGER } from './safety.mjs';
const UI_EXT = /\.(html?|jsx|tsx|vue|svelte|m?js|cjs|ts|css|scss)$/i;
const CODE_EXT = /\.(html?|jsx|tsx|vue|svelte|m?js|cjs|ts)$/i;

// ---------------------------------------------------------------- git helpers
function git(repo, args, { allowFail = false } = {}) {
  const r = spawnSync('git', ['-C', repo, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) throw new Error('git ' + args.join(' ') + ' failed: ' + (r.stderr || '').trim());
  return r.status === 0 ? r.stdout : null;
}
function isGitRepo(repo) {
  return spawnSync('git', ['-C', repo, 'rev-parse', '--git-dir'], { encoding: 'utf8' }).status === 0;
}
const parseLog = (s) => (s || '').split('\n').filter(Boolean).map((l) => { const [hash, ...t] = l.split('\t'); return { hash, subject: t.join('\t') }; });

// Collect the unified diff text (plus untracked files for --working).
export function collectDiff({ repo = '.', base, diff, staged = false, working = false, pr } = {}, log = console.error) {
  repo = path.resolve(String(repo));
  if (!fs.existsSync(repo)) throw new Error('repo not found: ' + repo);
  const notes = [];
  const inRepo = isGitRepo(repo);
  if (pr != null && pr !== true) {
    const r = spawnSync('gh', ['pr', 'diff', String(pr)], { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (!r.error && r.status === 0 && r.stdout.trim()) {
      const v = spawnSync('gh', ['pr', 'view', String(pr), '--json', 'title', '-q', '.title'], { cwd: repo, encoding: 'utf8' });
      const title = v.status === 0 ? v.stdout.trim() : '';
      return { repo, source: 'gh pr diff ' + pr, range: 'PR #' + pr, text: r.stdout, commits: title ? [{ hash: 'PR#' + pr, subject: title }] : [], notes };
    }
    const why = r.error ? r.error.code : (r.stderr || '').trim().split('\n')[0];
    log('[diff] gh pr diff ' + pr + ' unavailable (' + why + '); falling back to local refs');
    notes.push('gh pr diff ' + pr + ' failed (' + why + '); used local refs instead');
    if (inRepo) {
      const cands = ['pr-' + pr, 'pr/' + pr, 'refs/pull/' + pr + '/head', 'pull/' + pr + '/head'];
      const ref = cands.find((c) => git(repo, ['rev-parse', '--verify', '-q', c], { allowFail: true }));
      if (ref) {
        const mb = (git(repo, ['merge-base', 'HEAD', ref], { allowFail: true }) || '').trim();
        diff = (mb || 'HEAD~1') + '..' + ref;
        log('[diff] using local ref ' + ref);
      }
    }
  }
  if (!inRepo) throw new Error(repo + ' is not a git repository');
  let text = '', range = '', commits = [];
  if (staged) {
    text = git(repo, ['diff', '--cached', '--no-color', '-U3']); range = '--staged';
  } else if (working) {
    const hasHead = git(repo, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true }) != null;
    text = hasHead ? git(repo, ['diff', 'HEAD', '--no-color', '-U3']) : git(repo, ['diff', '--cached', '--no-color', '-U3']);
    range = '--working (uncommitted changes)';
    const untracked = (git(repo, ['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean);
    for (const f of untracked) {
      if (!UI_EXT.test(f)) continue;
      const full = path.join(repo, f);
      let body = '';
      try { if (fs.statSync(full).size > 2 * 1024 * 1024) continue; body = fs.readFileSync(full, 'utf8'); } catch { continue; }
      if (body.includes('\0')) continue;
      const lines = body.replace(/\n$/, '').split('\n');
      text += 'diff --git a/' + f + ' b/' + f + '\nnew file mode 100644\n--- /dev/null\n+++ b/' + f + '\n@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map((l) => '+' + l).join('\n') + '\n';
    }
  } else {
    let spec;
    if (diff && diff !== true) spec = String(diff);
    else spec = (base && base !== true ? String(base) : 'HEAD~1') + '..HEAD';
    range = spec;
    const parts = spec.split(/\.\.\.?/);
    const missing = parts.filter((p) => p && git(repo, ['rev-parse', '--verify', '-q', p + '^{commit}'], { allowFail: true }) == null);
    if (missing.length) {
      if (base || diff || process.env.CI) throw Error('Missing diff base. Fetch the PR base and head commits before recording.');
      const empty = git(repo, ['hash-object', '-t', 'tree', '--stdin']).trim();
      log('[diff] ref ' + missing.join(', ') + ' not found; diffing the whole repository against HEAD');
      notes.push('ref ' + missing.join(', ') + ' not found; diffed the whole repository');
      text = git(repo, ['diff', '--no-color', '-U3', empty, 'HEAD']);
      range = '(empty tree)..HEAD';
      commits = parseLog(git(repo, ['log', '--format=%h%x09%s', '-n', '20'], { allowFail: true }));
    } else {
      if (spec.startsWith('-')) throw Error('Invalid revision range');
      text = git(repo, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '-U3', spec, '--']);
      const lr = spec.includes('..') ? spec.replace('...', '..') : spec + '^!';
      commits = parseLog(git(repo, ['log', '--format=%h%x09%s', lr], { allowFail: true }));
    }
  }
  return { repo, source: 'git diff ' + range, range, text, commits, notes };
}

// ------------------------------------------------------------ diff parsing
export function parseUnifiedDiff(text) {
  const files = [];
  let cur = null, inHunk = false;
  for (const line of text.split('\n')) {
    const m = line.match(/^diff --git a\/(.+) b\/(.+)$/) || line.match(/^diff --git "a\/(.+)" "b\/(.+)"$/);
    if (m) { cur = { path: m[2], oldPath: m[1], status: 'modified', added: [], removed: [] }; files.push(cur); inHunk = false; continue; }
    if (!cur) continue;
    if (line.startsWith('new file mode')) { cur.status = 'added'; continue; }
    if (line.startsWith('deleted file mode')) { cur.status = 'deleted'; continue; }
    if (line.startsWith('rename to ')) { cur.status = 'renamed'; cur.path = line.slice(10); continue; }
    if (line.startsWith('+++ ')) { const p = line.slice(4).trim(); if (p !== '/dev/null') cur.path = p.replace(/^"?b\//, '').replace(/"$/, ''); continue; }
    if (line.startsWith('--- ')) continue;
    if (line.startsWith('@@')) { inHunk = true; cur.added.push({ sep: true }); continue; }
    if (!inHunk) continue;
    if (line.startsWith('+')) cur.added.push(line.slice(1));
    else if (line.startsWith('-')) cur.removed.push(line.slice(1));
  }
  for (const f of files) {
    f.addedText = f.added.map((l) => (typeof l === 'object' ? '\n;\n' : l)).join('\n');
    f.removedText = f.removed.join('\n');
    f.addedLines = f.added.filter((l) => typeof l === 'string').length;
    f.removedLines = f.removed.length;
    delete f.added; delete f.removed;
  }
  return files;
}

// --------------------------------------------------------- element parsing
const TAG_KIND = { button: 'button', a: 'link', input: 'input', textarea: 'input', select: 'input', dialog: 'dialog', summary: 'button' };
const INPUT_BUTTON_TYPES = new Set(['button', 'submit', 'reset']);

function attrsOf(s) {
  const attrs = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{[^{}]*\})*)\}|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(s))) {
    const k = m[1].toLowerCase().replace(/^(v-bind:|:)/, '');
    if (m[4] != null) {
      const lit = m[4].trim().match(/^['"`]([^'"`]*)['"`]$/);
      attrs[k] = lit ? lit[1] : null;
      if (!lit) attrs[k + ':dynamic'] = m[4].trim();
      continue;
    }
    attrs[k] = m[2] ?? m[3] ?? m[5] ?? '';
  }
  return attrs;
}

function cleanText(s) {
  return String(s || '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^{}]*\}/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
const lead = (s) => String(s || '').replace(/^[^A-Za-z0-9\u4e00-\u9fff]+/, '').trim();
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const cssq = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const idSel = (id) => (/^[A-Za-z_][\w-]*$/.test(id) ? '#' + id : '[id="' + cssq(id) + '"]');

function kindOf(tag, attrs) {
  const t = tag.toLowerCase();
  const role = (attrs.role || '').toLowerCase();
  if (role === 'tab') return 'tab';
  if (role === 'dialog' || role === 'alertdialog' || attrs['aria-modal'] === 'true' || t === 'dialog') return 'dialog';
  if (t === 'input') return INPUT_BUTTON_TYPES.has((attrs.type || 'text').toLowerCase()) ? 'button' : 'input';
  if (TAG_KIND[t]) return TAG_KIND[t];
  if (/^(Modal|Dialog|Drawer|Sheet|.*Modal|.*Dialog|.*Drawer)$/.test(tag) && /^[A-Z]/.test(tag)) return 'dialog';
  if (/^(button|iconbutton)$/i.test(tag) || (/Button$/.test(tag) && /^[A-Z]/.test(tag))) return 'button';
  if (/^(link|navlink|router-link|nuxtlink)$/i.test(tag) || (/Link$/.test(tag) && /^[A-Z]/.test(tag))) return 'link';
  if (/^(Input|TextField|TextInput|Select|.*Input)$/.test(tag) && /^[A-Z]/.test(tag)) return 'input';
  if (/^Tab$|\.Tab$/.test(tag)) return 'tab';
  if (role === 'button') return 'button';
  if (role === 'link') return 'link';
  const cls = (attrs.class || attrs.classname || '') + ' ' + (attrs.id || '');
  if (/^(div|section|aside)$/.test(t) && /(^|[\s_-])(modal|dialog|drawer)([\s_-]|$)/i.test(cls) && !/overlay|backdrop|mask/i.test(cls)) return 'dialog';
  if (/^(div|span)$/.test(t) && /(^|[\s_-])(btn|button)([\s_-]|$)/i.test(cls)) return 'button';
  return null;
}

function selectorsFor(kind, tag, a, text) {
  const sels = [];
  const t = /^[a-z][a-z0-9-]*$/.test(tag) ? tag.toLowerCase() : '';
  if (a.id) sels.push(idSel(a.id));
  for (const k of ['data-testid', 'data-test', 'data-cy', 'data-test-id']) if (a[k]) sels.push('[' + k + '="' + cssq(a[k]) + '"]');
  if (a['aria-label']) sels.push('[aria-label="' + cssq(a['aria-label']) + '"]');
  if (a.name && kind === 'input') sels.push((t || '') + '[name="' + cssq(a.name) + '"]');
  if (a.placeholder && kind === 'input') sels.push('[placeholder="' + cssq(a.placeholder) + '"]');
  const label = text || a['aria-label'] || a.value || a.title || '';
  if (label && label.length <= 40 && ['button', 'link', 'tab'].includes(kind)) {
    sels.push((t === 'button' || t === 'a' ? t : '') + ':text-is("' + cssq(label) + '")');
    sels.push((kind === 'link' ? 'a' : kind === 'button' ? 'button' : '') + ':has-text("' + cssq(label) + '")');
  }
  const h = a.href || a.to;
  if (kind === 'link' && h && !/[${]/.test(h)) sels.push('a[href="' + cssq(h) + '"]');
  const cls = (a.class || a.classname || '').split(/\s+/).filter((c) => c && !/^(btn|button|primary|secondary|ghost|active|on|show|hidden)$/i.test(c) && /^[\w-]+$/.test(c));
  if (!sels.length && cls.length) sels.push('.' + cls[0]);
  return [...new Set(sels)];
}

function findClose(src, from, tag) {
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const open = new RegExp('<' + esc + '(?=[\\s/>])', 'g');
  const close = new RegExp('</' + esc + '\\s*>', 'g');
  let depth = 1, pos = from;
  while (pos < src.length) {
    open.lastIndex = pos; close.lastIndex = pos;
    const o = open.exec(src), c = close.exec(src);
    if (!c) return -1;
    if (o && o.index < c.index) { depth++; pos = o.index + 1; continue; }
    depth--;
    if (depth === 0) return c.index;
    pos = c.index + 1;
  }
  return -1;
}

const SKIP_TAGS = /^(script|style|br|hr|img|meta|link|path|svg|circle|rect|line|polyline|polygon|g|defs|use|stop|html|head|body)$/i;

export function extractElements(src, file) {
  const out = [];
  const re = /<([A-Za-z][\w.-]*)((?:\s+(?:[^\s"'<>\/=]+|\/(?!>))(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^\s"'<>]+))?)*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    const tag = m[1];
    if (SKIP_TAGS.test(tag)) continue;
    const attrs = attrsOf(m[2] || '');
    const kind = kindOf(tag, attrs);
    if (!kind) continue;
    let inner = '';
    if (!m[3] && !/^input$/i.test(tag)) {
      const end = findClose(src, re.lastIndex, tag);
      if (end >= 0 && end - re.lastIndex < 6000) inner = src.slice(re.lastIndex, end);
    }
    let text = cleanText(inner);
    if (kind === 'input') text = attrs.placeholder || attrs['aria-label'] || '';
    if (!text && kind !== 'input' && kind !== 'dialog') text = attrs['aria-label'] || attrs.title || (INPUT_BUTTON_TYPES.has((attrs.type || '').toLowerCase()) ? attrs.value : '') || '';
    if (kind === 'dialog') {
      // a dialog's label is its title, not all of its body text
      const h = inner.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
      text = attrs['aria-label'] || (h ? cleanText(h[1]) : '') || (text.length <= 40 ? text : '');
    }
    if (text.length > 80) text = text.slice(0, 80);
    if (!text && !attrs.id && !attrs['data-testid'] && !attrs['aria-label'] && kind !== 'dialog' && kind !== 'input') continue;
    out.push({
      kind, tag, text, file, _start: m.index,
      id: attrs.id || null,
      testId: attrs['data-testid'] || attrs['data-test'] || attrs['data-cy'] || null,
      ariaLabel: attrs['aria-label'] || null,
      class: attrs.class || attrs.classname || null,
      href: attrs.href || attrs.to || null,
      placeholder: attrs.placeholder || null,
      selectors: selectorsFor(kind, tag, attrs, text),
    });
  }
  return out;
}

// Elements created imperatively: const b = document.createElement("button"); b.id = "x"; b.textContent = "Label"
function extractCreated(src, file) {
  const out = [];
  const re = /([\w$]+)\s*=\s*document\.createElement\(\s*['"`](\w+)['"`]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    const v = m[1].replace(/\$/g, '\\$'), tag = m[2];
    const body = src.slice(m.index, m.index + 1500);
    const g = (rx) => { const r = body.match(rx); return r ? r[1] : null; };
    const attrs = {
      id: g(new RegExp('\\b' + v + '\\.id\\s*=\\s*[\'"\`]([^\'"\`]+)')),
      class: g(new RegExp('\\b' + v + '\\.className\\s*=\\s*[\'"\`]([^\'"\`]+)')),
      'aria-label': g(new RegExp('\\b' + v + '\\.setAttribute\\(\\s*[\'"\`]aria-label[\'"\`]\\s*,\\s*[\'"\`]([^\'"\`]+)')),
      'data-testid': g(new RegExp('\\b' + v + '\\.(?:dataset\\.testid\\s*=\\s*|setAttribute\\(\\s*[\'"\`]data-testid[\'"\`]\\s*,\\s*)[\'"\`]([^\'"\`]+)')),
      role: g(new RegExp('\\b' + v + '\\.setAttribute\\(\\s*[\'"\`]role[\'"\`]\\s*,\\s*[\'"\`]([^\'"\`]+)')),
      href: g(new RegExp('\\b' + v + '\\.href\\s*=\\s*[\'"\`]([^\'"\`]+)')),
      placeholder: g(new RegExp('\\b' + v + '\\.placeholder\\s*=\\s*[\'"\`]([^\'"\`]+)')),
    };
    for (const k of Object.keys(attrs)) if (attrs[k] == null) delete attrs[k];
    const kind = kindOf(tag, attrs);
    if (!kind) continue;
    const text = g(new RegExp('\\b' + v + '\\.(?:textContent|innerText)\\s*=\\s*[\'"\`]([^\'"\`]+)')) || attrs['aria-label'] || '';
    out.push({ kind, tag, text, file, id: attrs.id || null, testId: attrs['data-testid'] || null, ariaLabel: attrs['aria-label'] || null, class: attrs.class || null, href: attrs.href || null, placeholder: attrs.placeholder || null, selectors: selectorsFor(kind, tag, attrs, text), createdInScript: true });
  }
  const ih = /\.innerHTML\s*\+?=\s*(['"`])([\s\S]*?)\1/g;
  while ((m = ih.exec(src))) out.push(...extractElements(m[2], file).map((e) => ({ ...e, createdInScript: true })));
  return out;
}

function dialogSpans(src) {
  const spans = [];
  const re = /<([A-Za-z][\w.-]*)((?:\s+(?:[^\s"'<>\/=]+|\/(?!>))(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^\s"'<>]+))?)*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    if (SKIP_TAGS.test(m[1]) || m[3]) continue;
    if (kindOf(m[1], attrsOf(m[2] || '')) !== 'dialog') continue;
    const end = findClose(src, re.lastIndex, m[1]);
    if (end >= 0) spans.push([m.index, end]);
  }
  return spans;
}

const keyOf = (e) => [e.kind, norm(e.text), e.id || '', e.testId || '', e.ariaLabel || '', e.placeholder || ''].join('|');

function routeFromFile(p, status) {
  if (status !== 'added') return null;
  const f = p.replace(/\\/g, '/');
  let m;
  if ((m = f.match(/(?:^|\/)(?:src\/)?app\/(.*?)\/?page\.(jsx|tsx|js|ts|mdx)$/))) {
    const seg = m[1].split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !/^@/.test(s));
    return '/' + seg.join('/');
  }
  if ((m = f.match(/(?:^|\/)(?:src\/)?pages\/(.+)\.(jsx|tsx|js|ts|vue|astro|mdx)$/))) {
    const s = m[1].replace(/(^|\/)index$/, '');
    if (/^(_app|_document|_error|api\/|api$)/.test(s)) return null;
    return '/' + s;
  }
  if ((m = f.match(/(?:^|\/)src\/routes\/(.*?)\/?\+page\.(svelte|ts|js)$/))) return '/' + m[1].split('/').filter((s) => s && !/^\(.*\)$/.test(s)).join('/');
  if (/\.html?$/i.test(f)) return '/' + f.replace(/^\.?\//, '').replace(/^(public|static|dist)\//, '');
  return null;
}

export function extractRoutes(f) {
  const routes = [];
  const add = (route, via) => {
    if (!route || /^(https?:|mailto:|tel:|javascript:)/i.test(route) || /\.(png|jpe?g|svg|css|js|ico|woff2?|json)$/i.test(route)) return;
    if (route.startsWith('#')) { if (!route.startsWith('#/')) return; }
    else if (!route.startsWith('/')) route = '/' + route;
    routes.push({ route, via, file: f.path });
  };
  const fr = routeFromFile(f.path, f.status);
  if (fr) add(fr, 'new page file');
  if (!CODE_EXT.test(f.path) || f.status === 'deleted') return routes;
  const src = f.addedText;
  let m;
  const routeTag = /<(Route|route)\b([^>]*)>/g;
  while ((m = routeTag.exec(src))) { const a = attrsOf(m[2]); if (a.path) add(a.path, '<' + m[1] + ' path>'); }
  const objPath = /\bpath\s*:\s*['"`]([^'"`]+)['"`]/g;
  while ((m = objPath.exec(src))) {
    const around = src.slice(Math.max(0, m.index - 200), m.index + 300);
    if (/component|element|redirect|children|\bname\s*:|lazy/.test(around) && !/^(svg|d)$/.test(m[1])) add(m[1], 'router config');
  }
  const href = /\b(?:href|to)\s*=\s*(?:["']([^"']+)["']|\{\s*["'`]([^"'`]+)["'`]\s*\})/g;
  while ((m = href.exec(src))) add(m[1] || m[2], 'link href');
  return routes;
}

function inferFeature({ elements, routes, commits }) {
  const subjects = commits.map((c) => c.subject).filter((s) => s && !/^merge\b/i.test(s));
  const clickable = elements.filter((e) => ['button', 'link', 'tab'].includes(e.kind) && lead(e.text) && !/^(cancel|close|ok|×|x)$/i.test(lead(e.text)));
  const newPage = routes.find((r) => r.via !== 'link href');
  let name = '';
  if (clickable.length) name = lead(clickable[0].text);
  else if (newPage) name = newPage.title || lead((newPage.route.split('/').filter(Boolean).pop() || '').replace(/\.html?$/, '').replace(/[-_]/g, ' '));
  else if (elements.length) name = lead(elements[0].text || elements[0].ariaLabel || elements[0].placeholder || '');
  let summary = subjects[0] || '';
  if (!summary) summary = name ? 'Add ' + name : 'UI update';
  if (!name && summary) name = summary.replace(/^(feat|feature|add|added|adds|ui)(\([^)]*\))?:?\s*/i, '').replace(/^(add|adds|added|new)\s+/i, '');
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name: name || 'New feature', summary, commits: subjects };
}

export function analyzeDiff(opts = {}, log = console.error) {
  const d = collectDiff(opts, log);
  const parsed = parseUnifiedDiff(d.text);
  const files = parsed.map((f) => ({ path: f.path, status: f.status, addedLines: f.addedLines, removedLines: f.removedLines, ui: UI_EXT.test(f.path) }));
  const elements = [], routes = [], globalSeen = new Set();
  for (const f of parsed) {
    if (!CODE_EXT.test(f.path) || f.status === 'deleted') continue;
    const added = [...extractElements(f.addedText, f.path), ...extractCreated(f.addedText, f.path)];
    const before = new Set([...extractElements(f.removedText, f.path), ...extractCreated(f.removedText, f.path)].map((e) => keyOf(e) + '|' + (e.href || '')));
    const seen = new Set();
    for (const e of added) {
      const k = keyOf(e) + '|' + (e.href || '');
      if (globalSeen.has(k)) continue;
      globalSeen.add(k);
      // unchanged elements that were removed and re-added (moved / reformatted) are not new
      if (before.has(k) || seen.has(k)) continue;
      seen.add(k);
      elements.push(e);
    }
    routes.push(...extractRoutes(f));
  }
  const rseen = new Set();
  const routesD = routes.filter((r) => { if (rseen.has(r.route)) return false; rseen.add(r.route); return true; });
  // a link href only counts as a new route if it points at a page that is new, or it is not just an anchor
  for (const r of routesD) {
    const f = parsed.find((x) => x.path === r.file);
    if (r.via === 'new page file' && f) {
      const t = f.addedText.match(/<title>([^<]+)<\/title>/i) || f.addedText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (t) r.title = cleanText(t[1]);
    }
    const link = elements.find((e) => e.href && ('/' + e.href.replace(/^\.?\//, '')) === ('/' + r.route.replace(/^\.?\//, '')));
    if (link && link.text) r.linkText = link.text;
    const addedPage = parsed.some((x) => x.status === 'added' && ('/' + x.path).endsWith(r.route));
    r.newPage = r.via !== 'link href' || addedPage;
  }
  // controls that live inside a newly added dialog are part of that dialog
  for (const f of parsed) {
    const spans = dialogSpans(f.addedText);
    for (const e of elements) if (e.file === f.path && e._start != null && e.kind !== 'dialog' && spans.some(([a, b]) => e._start > a && e._start < b)) e.inDialog = true;
  }
  for (const e of elements) delete e._start;
  for (const e of elements) e.danger = unsafeAction(e.text, e.ariaLabel, e.id);
  const feature = inferFeature({ elements, routes: routesD, commits: d.commits });
  return {
    repo: d.repo, source: d.source, range: d.range, generatedAt: new Date().toISOString(),
    commits: d.commits, notes: d.notes,
    files, uiFilesChanged: files.filter((f) => f.ui).length,
    feature, elements, routes: routesD,
    counts: { files: files.length, elements: elements.length, routes: routesD.length },
  };
}

// ------------------------------------------------- live DOM matching + story
const DIALOG_SEL = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], .overlay.show, .modal.show, [class*="modal"].open, [class*="drawer"].open';

async function snapshot(page) {
  return await page.evaluate((dsel) => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
    const dialogs = [...document.querySelectorAll(dsel)].filter(vis).map((el) => (el.id ? '#' + el.id : String(el.className)));
    const ids = [...document.querySelectorAll('[id]')].filter(vis).map((el) => el.id);
    const text = (document.body && document.body.innerText) || '';
    return { url: location.href, dialogs, ids, textLen: text.length, text: text.slice(0, 20000) };
  }, DIALOG_SEL);
}

async function probe(page, sels) {
  let hidden = null;
  for (const sel of sels || []) {
    try {
      const loc = page.locator(sel);
      const n = await loc.count();
      for (let i = 0; i < Math.min(n, 10); i++) {
        const l = loc.nth(i);
        if (await l.isVisible()) {
          const info = await l.evaluate((el) => ({ tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60), inNav: !!el.closest('nav, header, [role="navigation"], aside'), href: el.getAttribute('href') }));
          return { found: true, visible: true, selector: sel, ...(n > 1 ? { nth: i } : {}), matches: n, ...info };
        }
      }
      if (n > 0 && !hidden) hidden = { found: true, visible: false, selector: sel, matches: n };
    } catch { /* selector not supported here; try the next */ }
  }
  return hidden || { found: false, visible: false };
}

async function gotoPath(page, base, p) {
  const u = new URL(p, base.endsWith('/') ? base : base + '/').href;
  const r = await page.goto(u, { waitUntil: 'load' }).catch(() => null);
  await page.waitForTimeout(500);
  return r ? r.status() : 0;
}

export async function buildLaunchStoryboard(summary, opts = {}, log = console.error) {
  const url = opts.url && opts.url !== true ? String(opts.url) : null;
  if (!url) throw new Error('--url required');
  const repo = path.resolve(String(opts.repo || '.'));
  const serveCwd = opts.cwd ? path.resolve(String(opts.cwd)) : repo;
  const sbStub = { url, serve: opts.serve && opts.serve !== true ? { command: String(opts.serve), cwd: serveCwd } : undefined };
  assertLocalTarget(url, sbStub.serve);
  const pinned = !!process.env.WV_LOCAL_ORIGIN;
  const server = await ensureServer(sbStub, process.cwd(), log);
  const viewport = { width: 1440, height: 900 };
  let context;
  const notes = [];
  const feature = String(opts.feature && opts.feature !== true ? opts.feature : summary.feature.name);
  const lang = resolveLocale(opts.locale);
  const word = copy[lang];
  const labelFor = (label, ui) => label + (lang === 'ja' || lang === 'zh-CN' ? ' · ' : ' — ') + ui;
  const what = labelFor(word.whatsNew, feature);
  const title = String(opts.title && opts.title !== true ? opts.title : what);
  const match = { elements: [], routes: [], navLinks: [] };
  const steps = [];
  try {
    // The first context chooses the shared process settings for the full job.
    const mode = pickMode(opts.mode || 'auto', opts.mode === 'standard' ? {} : status());
    const { zoom, windowSize } = captureLayout({ viewport }, opts, mode);
    const browser = await sessionBrowser(mode === 'native' ? {
      headless: false, args: ['--hide-scrollbars', '--disable-translate', '--window-position=0,0',
        '--window-size=' + windowSize.width + ',' + (windowSize.height + 87)],
    } : { headless: true, args: ['--hide-scrollbars', '--force-device-scale-factor=' + 2 * zoom] });
    context = await browser.newContext({ viewport, acceptDownloads: false, ...localOptions() });
    await guardContext(context);
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'load' });
    if (pinned && !response?.ok()) throw Error('Could not load the pinned preview page');
    await page.waitForTimeout(700);
    const home = await snapshot(page);

    // 1. match diff elements against the live home view
    for (const e of (pinned ? summary.elements.slice(0, 64) : summary.elements)) {
      if (pinned && (e.danger || !['button', 'tab', 'input'].includes(e.kind))) continue;
      const live = await probe(page, e.selectors);
      if (pinned && (live.matches !== 1 || live.href || (e.text && norm(live.text) !== norm(e.text)))) continue;
      match.elements.push({ ...e, live });
    }

    // 2. new pages / routes: is there a link on the home view, and does the route load?
    let routePlan = null;
    for (const r of (pinned ? [] : summary.routes)) {
      const bare = r.route.replace(/^\//, '');
      const linkSel = ['a[href="' + cssq(r.route) + '"]', 'a[href="./' + cssq(bare) + '"]', 'a[href="' + cssq(bare) + '"]'];
      const lp = await probe(page, linkSel);
      let status = 0, reachable = null;
      if (r.newPage || lp.found) {
        status = await gotoPath(page, url, r.route.startsWith('#') ? '/' + r.route : r.route);
        const s = await snapshot(page);
        reachable = status > 0 && status < 400 && s.text.trim().length > 0 && !/cannot get|page not found|404/i.test(s.text.slice(0, 300));
        await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(400);
      }
      const rec = { ...r, link: lp, status, reachable };
      match.routes.push(rec);
      if (!routePlan && (reachable || lp.visible) && r.newPage) routePlan = rec;
    }

    // 3. new controls hidden behind a nav tab / view: try nav entries
    const isShown = (m) => m.live.visible && m.kind !== 'dialog';
    if (!pinned && !opts.v2 && match.elements.some((m) => m.kind !== 'dialog') && !match.elements.some(isShown)) {
      const unmatched = match.elements.filter((m) => m.kind !== 'dialog');
      const navs = await page.evaluate(() => {
        const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
        return [...document.querySelectorAll('nav button, nav a, [role="tab"], header button, header a')].filter(vis).slice(0, 8).map((el) => {
          const t = (el.innerText || '').trim().replace(/\s+/g, ' ');
          return { text: t, selector: el.id ? '#' + CSS.escape(el.id) : t && t.length < 30 ? el.tagName.toLowerCase() + ':text-is("' + t.replace(/"/g, '\\"') + '")' : null };
        }).filter((x) => x.selector);
      });
      for (const nv of navs) {
        try { await page.locator(nv.selector).first().click({ timeout: 3000 }); } catch { continue; }
        await page.waitForTimeout(400);
        let hit = false;
        for (const m of unmatched) { const p = await probe(page, m.selectors); if (p.visible) { m.live = { ...p, viaNav: nv }; hit = true; } }
        if (hit) { match.navLinks.push(nv); break; }
      }
      await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(400);
    }

    // 4. pick the hero: a visible new control first, else a new page
    const visibleNew = match.elements.filter(isShown);
    const rank = (m) => ({ button: 0, tab: 1, link: 2, input: 3 }[m.kind] ?? 4) + (m.danger ? 10 : 0);
    visibleNew.sort((a, b) => rank(a) - rank(b));
    const hero = visibleNew[0] || null;
    const newDialog = summary.elements.find((e) => e.kind === 'dialog');

    steps.push({ action: 'caption', text: what, ms: 1500 });
    let outcome = null;
    if (hero) {
      const label = lead(hero.text || hero.ariaLabel || hero.placeholder || feature);
      if (hero.live.viaNav) steps.push({ action: 'click', target: hero.live.viaNav.selector, caption: labelFor(word.open, hero.live.viaNav.text), zoom: 1.25 });
      const step = { action: pinned || hero.danger || hero.kind === 'input' ? 'hover' : 'click', target: hero.live.selector };
      if (hero.live.nth != null) step.nth = hero.live.nth;
      if (pinned) { step.caption = word.control; step.afterMs = 1600; }
      else if (hero.danger) { step.caption = labelFor(word.whatsNew, label); step.afterMs = 1600; notes.push('"' + label + '" looks destructive; the storyboard only hovers it (danger-word guard).'); }
      else if (hero.kind === 'input') { step.caption = labelFor(word.whatsNew, label); step.afterMs = 1600; }
      else step.caption = labelFor(word.action, label);
      steps.push(step);
      if (!opts.v2 && step.action === 'click') {
        try {
          if (hero.live.viaNav) { await page.locator(hero.live.viaNav.selector).first().click({ timeout: 3000 }); await page.waitForTimeout(400); }
          const b = await snapshot(page);
          const loc = hero.live.nth != null ? page.locator(hero.live.selector).nth(hero.live.nth) : page.locator(hero.live.selector).first();
          await loc.click({ timeout: 4000 });
          await page.waitForTimeout(900);
          const a = await snapshot(page);
          const openedDialog = a.dialogs.find((d) => !b.dialogs.includes(d)) || null;
          const newIds = a.ids.filter((id) => !b.ids.includes(id));
          const urlChanged = a.url !== b.url;
          outcome = {
            type: openedDialog ? 'dialog' : urlChanged ? 'navigation' : (newIds.length || Math.abs(a.textLen - b.textLen) > 20) ? 'state' : 'none',
            dialog: openedDialog, url: urlChanged ? a.url : null, newIds: newIds.slice(0, 10), textDelta: a.textLen - b.textLen,
          };
        } catch (err) { outcome = { type: 'unknown', error: String(err.message || err).split('\n')[0] }; }
        await page.goto(url, { waitUntil: 'load' }).catch(() => {});
        if (outcome.type === 'dialog') {
          const dt = newDialog && newDialog.text ? 'the new \u201c' + newDialog.text + '\u201d' : 'what it opens';
          steps.push({ action: 'wait', ms: 1900, caption: labelFor(word.see, dt) });
        } else if (outcome.type === 'navigation') {
          steps.push({ action: 'wait', ms: 1500, caption: word.view });
          steps.push({ action: 'scroll', y: 400 });
          steps.push({ action: 'wait', ms: 800 });
        } else if (outcome.type === 'state') {
          const ctx = outcome.newIds[0];
          steps.push({ action: 'wait', ms: 1800, caption: word.results, ...(ctx ? { context: idSel(ctx) } : {}) });
        } else {
          steps.push({ action: 'wait', ms: 1200 });
        }
      }
      // end on the result: if a dialog is open, hold on it; otherwise glide back to the new control
      if (pinned || step.action === 'click' && outcome && ['dialog', 'navigation'].includes(outcome.type)) steps.push({ action: 'wait', ms: 900, zoomOut: true });
      else steps.push({ action: 'hover', target: hero.live.selector, zoom: 1.2, caption: what, afterMs: 1200, zoomOut: true });
    } else if (routePlan) {
      const pageName = routePlan.title || routePlan.linkText || routePlan.route;
      if (routePlan.link && routePlan.link.visible) steps.push({ action: 'click', target: routePlan.link.selector, caption: labelFor(word.open, lead(routePlan.link.text || pageName)) });
      else steps.push({ action: 'goto', url: routePlan.route, caption: labelFor(word.page, pageName) });
      steps.push({ action: 'wait', ms: 1700, caption: word.ready });
      steps.push({ action: 'scroll', y: 450 });
      steps.push({ action: 'wait', ms: 1100, caption: what });
    } else {
      notes.push('No UI addition from the diff was found in the live DOM. Make sure --url serves the NEW version, or edit storyboard.launch.json by hand.');
      steps.push({ action: 'wait', ms: 1500 });
    }

    const sb = {
      title, lang, tagline: String(opts.tagline && opts.tagline !== true ? opts.tagline : word.shipped),
      url,
      ...(opts.serve && opts.serve !== true ? { serve: { command: String(opts.serve), cwd: serveCwd } } : {}),
      viewport,
      outro: { headline: feature, cta: String(opts.cta && opts.cta !== true ? opts.cta : '') },
      steps,
      _launch: {
        note: 'Auto-generated from the git diff. Review and adjust captions, then re-run: walkthrough run <this file> --template ...',
        range: summary.range, feature,
        hero: hero ? { kind: hero.kind, text: hero.text, selector: hero.live.selector, danger: hero.danger, ...(hero.live.viaNav ? { viaNav: hero.live.viaNav.selector } : {}) } : null,
        route: routePlan ? { route: routePlan.route, via: routePlan.via } : null,
        outcome, notes,
      },
    };
    return { storyboard: sb, match, notes, feature, title };
  } finally {
    await context?.close().catch(() => {});
    stopServer(server);
  }
}

// ------------------------------------------------------------ launch pack
const relTo = (from, p) => (p ? path.relative(from, p).split(path.sep).join('/') || path.basename(p) : null);

export function writeLaunchPack(outDir, { summary, story, renders = [] }) {
  const pick = (r, keys) => { for (const k of keys) if (r && typeof r[k] === 'string') return path.resolve(outDir, r[k]); return null; };
  const mp4 = renders.map((r) => pick(r, ['file', 'mp4', 'webm', 'out'])).filter(Boolean);
  const gifs = renders.map((r) => pick(r, ['gif'])).filter(Boolean);
  const posters = renders.map((r) => pick(r, ['poster'])).filter(Boolean);
  const rv = (p) => relTo(outDir, p);
  const video = mp4[0] || null, gif = gifs[0] || null;
  const preview = gif || video;
  const feature = story.feature, title = story.title;
  const addedFiles = new Set(summary.files.filter((f) => f.status === 'added').map((f) => f.path));
  const newRouteSet = new Set(summary.routes.filter((r) => r.newPage).map((r) => '/' + r.route.replace(/^\.?\//, '')));
  const seenBullet = new Set();
  const controls = summary.elements.filter((e) => {
    if (e.kind === 'dialog' || e.inDialog) return false;
    // links inside a newly added page that just point back to existing pages are not the news
    if (e.kind === 'link' && addedFiles.has(e.file) && e.href && !newRouteSet.has('/' + e.href.replace(/^\.?\//, ''))) return false;
    const k = e.kind + '|' + lead(e.text || e.placeholder || '').toLowerCase();
    if (seenBullet.has(k)) return false;
    seenBullet.add(k);
    return true;
  });
  const dialogControls = summary.elements.filter((e) => e.kind !== 'dialog' && e.inDialog);
  const dialogs = summary.elements.filter((e) => e.kind === 'dialog');
  const newPages = summary.routes.filter((r) => r.newPage);
  const bullets = [];
  for (const e of controls) bullets.push('New ' + e.kind + (lead(e.text) ? ' **' + lead(e.text) + '**' : e.placeholder ? ' (**' + e.placeholder + '**)' : '') + ' in `' + e.file + '`');
  for (const e of dialogs) {
    const inside = dialogControls.map((c) => lead(c.text)).filter(Boolean);
    bullets.push('New dialog/panel' + (e.text ? ' **' + e.text + '**' : '') + (inside.length && e === dialogs[0] ? ' (with ' + inside.map((t) => '**' + t + '**').join(', ') + ')' : '') + ' in `' + e.file + '`');
  }
  if (!dialogs.length) for (const c of dialogControls) controls.push(c);
  for (const r of newPages) bullets.push('New page `' + r.route + '`' + (r.title ? ' — ' + r.title : ''));
  if (!bullets.length) bullets.push(summary.feature.summary);
  // Chinese versions of the same bullets
  const kindZh = { button: '按钮', link: '入口链接', input: '输入框', tab: '标签页' };
  const bulletsZh = [];
  for (const e of controls) bulletsZh.push('新增' + (kindZh[e.kind] || '控件') + (lead(e.text) ? '「' + lead(e.text) + '」' : e.placeholder ? '「' + e.placeholder + '」' : ''));
  for (const e of dialogs) {
    const inside = dialogControls.map((c) => lead(c.text)).filter(Boolean);
    bulletsZh.push('新增弹窗' + (e.text ? '「' + e.text + '」' : '') + (inside.length && e === dialogs[0] ? '（含「' + inside.join('」「') + '」）' : ''));
  }
  for (const r of newPages) bulletsZh.push('新增页面 ' + r.route + (r.title ? '（' + r.title + '）' : ''));
  if (!bulletsZh.length) bulletsZh.push(summary.feature.summary);
  const plain = (b) => b.replace(/\*\*/g, '').replace(/`/g, '');
  const heroText = story.storyboard._launch.hero && story.storyboard._launch.hero.text;
  const heroClean = lead(heroText || (controls[0] && (controls[0].text || controls[0].placeholder)) || feature);
  const commits = summary.commits.map((c) => '- `' + c.hash + '` ' + c.subject).join('\n');
  const filesList = summary.files.map((f) => '- `' + f.path + '` (' + f.status + ', +' + f.addedLines + ' / -' + f.removedLines + ')').join('\n');
  const squash = (arr) => arr.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');

  const changelog = ['### ✨ ' + feature, '', ...bullets.map((b) => '- ' + b), ...(commits ? ['', 'Commits:', commits] : [])].join('\n');
  const release = squash([
    '## What\'s new: ' + feature, '',
    summary.feature.summary || '', '',
    preview ? '![' + feature + ' demo](' + rv(preview) + ')' : '',
    video && gif ? '[▶ Watch the full video](' + rv(video) + ')' : '', '',
    ...bullets.map((b) => '- ' + b),
  ]);
  const xEn = [
    '🚀 Just shipped: ' + feature, '',
    heroClean && heroClean.toLowerCase() !== feature.toLowerCase() ? 'Look for the new "' + heroClean + '"' + (newPages.length ? ' and the new ' + newPages[0].route + ' page' : '') + ' — see it in action below.' : (newPages.length ? 'Meet the new ' + newPages[0].route + ' page — see it in action below.' : (heroClean ? 'One click on the new "' + heroClean + '" — see it in action below.' : 'See it in action below.')),
    '', '🎥 Demo attached.', '', '#buildinpublic #newfeature',
  ].join('\n');
  const xZh = [
    '🚀 新功能上线：' + feature, '',
    heroClean ? '找到新的「' + heroClean + '」' + (newPages.length ? '，还有全新的 ' + newPages[0].route + ' 页面' : '') + '，点一下就能体验。' : '快来体验这次更新。',
    '', '🎥 演示视频见下方。',
  ].join('\n');
  const xhs = [
    '【标题】新功能上线｜' + feature + ' ✨', '',
    '刚给产品加了新东西！', ...bulletsZh.map((b) => '✅ ' + b), '',
    '录了一段演示，看看效果 👇', '', '#新功能 #产品更新 #独立开发 #效率工具',
  ].join('\n');
  const readme = squash([
    '## ✨ What\'s New', '',
    '**' + feature + '**' + (summary.feature.summary ? ' — ' + summary.feature.summary : ''), '',
    preview ? '![' + feature + '](' + rv(preview) + ')' : '', '',
    ...bullets.map((b) => '- ' + b),
  ]);

  const pack = {
    feature, title, range: summary.range,
    assets: { videos: mp4.map(rv), gifs: gifs.map(rv), posters: posters.map(rv), storyboard: 'storyboard.launch.json', diffSummary: 'diff-summary.json' },
    detected: { elements: summary.elements.map((e) => ({ kind: e.kind, text: e.text, selector: e.selectors[0] || null, file: e.file })), routes: summary.routes },
    copy: { changelog, release, x_en: xEn, x_zh: xZh, xiaohongshu_zh: xhs, readme_whats_new: readme },
    posted: false,
    note: 'Local drafts only. Nothing was posted anywhere; review and edit before publishing.',
  };
  const md = [
    '# Launch pack: ' + feature, '',
    '> Generated locally from `' + summary.source + '`. These are drafts — review them before publishing. Nothing has been posted.', '',
    '## Assets', '',
    ...mp4.map((p) => '- Video: `' + rv(p) + '`'),
    ...gifs.map((p) => '- GIF: `' + rv(p) + '`'),
    ...posters.map((p) => '- Poster: `' + rv(p) + '`'),
    '- Storyboard: `storyboard.launch.json`', '- Diff summary: `diff-summary.json`', '',
    '## Detected changes', '',
    ...bullets.map((b) => '- ' + b), '',
    'Files:', '', filesList || '- (none)', '',
    '## Changelog / Release notes', '', changelog, '',
    '## GitHub PR / Release description', '', release, '',
    '## X / Twitter (English)', '', '```text', xEn, '```', '',
    '## X / Twitter（中文）', '', '```text', xZh, '```', '',
    '## 小红书 / 微信 / 朋友圈（中文）', '', '```text', xhs, '```', '',
    '## README "What\'s New"', '', readme, '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'launch-pack.md'), md);
  fs.writeFileSync(path.join(outDir, 'launch-pack.json'), JSON.stringify(pack, null, 2));
  return pack;
}

// ---------------------------------------------------------------- standalone
