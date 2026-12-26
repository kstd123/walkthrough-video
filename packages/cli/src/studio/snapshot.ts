import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { hash, type Options } from '../common.ts';
import type { Platform } from '../mobile/plan.ts';
import type { NativeFile, Site } from './evidence.ts';

import { contextLimit, localSelection, sourceLimit as limit, sourceText } from './local-snapshot.ts';
const platformPatterns = {
  ios: /\.(?:swift|m|mm|h|storyboard|xib|strings|xcstrings|tsx|jsx|dart)$|(?:^|\/)Info\.plist$/i,
  android: /\.(?:kt|java|xml|tsx|jsx|dart)$|(?:^|\/)build\.gradle(?:\.kts)?$/i,
};
const ignored =
  /(?:^|\/)(?:\.|Pods\/|node_modules\/|vendor\/|build\/|dist\/|generated\/|DerivedData\/|third[_-]?party\/)|(?:signing|credential|google-services|GoogleService-Info|\.generated\.)/i;
const fixture =
  /(?:^|\/)(?:tests?|__tests__|androidTest\w*|testFixtures|[^/]+Tests)\/|(?:Tests?|Spec|UITests)\.(?:swift|kt|java|m|mm)$/i;
const unsafePath = /[\x00-\x1f\x7f-\x9f\\:\u202a-\u202e\u2066-\u2069\ufffd]/;
function eligible(file: string) {
  return (
    file.length <= 480 &&
    !ignored.test(file) &&
    !unsafePath.test(file) &&
    (platformPatterns.ios.test(file) || platformPatterns.android.test(file))
  );
}
// Keep Git and snapshot paths verbatim for evidence. Only the user's --entry
// hint may arrive with Windows separators or precomposed Unicode.
export function matchesEntry(file: string, value: string) {
  const hint = value.replaceAll('\\', '/').normalize('NFC');
  return hint === file.normalize('NFC') || hint === path.posix.basename(file).normalize('NFC');
}
// Hide comment bodies before both advisory indexing and exact line checks.
// Preserve line numbers, quoted slashes, nested Swift/Kotlin comments and XML
// CDATA. The digest always covers the original unmodified bytes.
export function uncomment(file: string, text: string) {
  const blank = (s: string) => s.replace(/[^\r\n]/g, ' ');
  if (/\.(xml|storyboard|xib|plist)$/i.test(file))
    return text.replace(/<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<!--[\s\S]*?(?:-->|$)/g,
      value => value.startsWith('<!--') ? blank(value) : value);
  if (!text.includes('//') && !text.includes('/*')) return text;
  const token = /\/\/[^\n]*|\/\*|#{0,12}"{3}|#{0,12}"|'''|['\x60]/g;
  const chunks: string[] = [];
  let start = 0;
  for (let m; (m = token.exec(text)); ) {
    if (m[0][0] !== '/') {
      const end = [...m[0]].reverse().join('');
      let pos = token.lastIndex;
      while (pos < text.length && !text.startsWith(end, pos)) pos += text[pos] === '\\' ? 2 : 1;
      token.lastIndex = pos + end.length;
      continue;
    }
    if (m[0] === '/*') {
      const block = /\/\*|\*\//g;
      block.lastIndex = token.lastIndex;
      let depth = 1;
      for (let part; depth && (part = block.exec(text)); ) depth += part[0] === '/*' ? 1 : -1;
      token.lastIndex = depth ? text.length : block.lastIndex;
    }
    chunks.push(text.slice(start, m.index), blank(text.slice(m.index, token.lastIndex)));
    start = token.lastIndex;
  }
  return start ? chunks.join('') + text.slice(start) : text;
}
function isSource(file: string, p: Platform) {
  if (!platformPatterns[p].test(file) || fixture.test(file)) return false;
  return (
    !/\.xml$/i.test(file) || /(?:^|\/)(?:layout|values|navigation|menu)(?:-[^/]+)?\/|^[^/]+\.xml$/i.test(file)
  );
}
export function readLocal(file: string, maxBytes = limit) {
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.size > maxBytes)
    throw Error('Use a small regular UTF-8 source, direction or scene file');
  const text = sourceText(fs.readFileSync(file));
  if (text === undefined) throw Error('Expected a UTF-8 text file');
  return text;
}
function changedRows(diff: string) {
  const lines: number[] = [];
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]),
      n = Number(m[2] ?? 1);
    for (let i = 0; i < n; i++) lines.push(start + i);
  }
  return lines;
}
export type Snapshot = ReturnType<typeof snapshot>;
// File content is inert. Resolve immutable commit and blob IDs once, even when a ref moves during a plan.
export function snapshot(o: Options, tutorial = false) {
  const whole = tutorial && o.repo && !o.working && !o.staged && !o.base;
  const folder = tutorial && o.source && fs.lstatSync(o.source).isDirectory();
  const pngs = new Map<string, string>();
  function asset(f: string) {
    return (
      /(?:^|\/)(?:drawable(?:-[\w-]+)?|[^/]+\.imageset)\/[\w@.-]+\.png$/i.test(f) &&
      !ignored.test(f) &&
      !unsafePath.test(f)
    );
  }
  function raster(file: string) {
    const id = pngs.get(file);
    if (!id) return;
    if (folder) return localImages.get(file);
    const b = execFileSync('git', [...prefix(), 'cat-file', 'blob', id], {
      env,
      maxBuffer: 2 * 1024 * 1024,
      timeout: 10000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (b.length > 2 * 1024 * 1024) throw Error('Invalid or changed image');
    return b;
  }
  const pngHashes = new Map<string, string>(),
    localImages = new Map<string, Buffer>();
  const scope = o.working ? 'working' : o.staged ? 'staged' : undefined;
  if (
    scope &&
    (!o.repo || o.source || o.base !== undefined || o.head !== undefined || (o.working && o.staged))
  )
    throw Error('Select one of --working or --staged with --repo and no revision options');
  const warnings = new Set<string>();
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name))),
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_ALLOW_PROTOCOL: '',
  };
  const prefix = () => [
    '-C',
    path.resolve(o.repo),
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'maintenance.auto=false',
    '--literal-pathspecs',
    '--no-pager',
  ];
  const git = (...args: string[]) =>
    execFileSync('git', [...prefix(), ...args], {
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 24 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
  // Only raw object IDs go through cat-file. Never ask Git for filtered or
  // text-converted data, or use a checkout to materialize a historical file.
  function read(items: Map<string, string>, remaining: number, advisory = false) {
    const texts = new Map<string, string>();
    if (!items.size) return texts;
    const batch = (format: string, ids: string[]) =>
      execFileSync('git', [...prefix(), 'cat-file', format], {
        input: ids.join('\n') + '\n',
        timeout: 20000,
        maxBuffer: 18 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
        env,
      });
    const sizes = batch('--batch-check=%(objectsize)', [...items.values()])
      .toString()
      .trim()
      .split('\n')
      .map(Number);
    // Check many small files in one Git process. Split the blob responses by
    // byte count so a batch of large files still fits the pipe buffer.
    const groups: [string, string][][] = [];
    let weight = 0, index = 0;
    for (const [file, id] of items) {
      const size = sizes[index++];
      if (!(size >= 0 && size <= limit)) {
        warnings.add('Skipped unavailable or oversized source: ' + file);
        continue;
      }
      if (advisory && size > remaining) continue;
      remaining -= size;
      if (remaining < 0)
        throw Error('Native context exceeds 16 MiB. Narrow the revision range or specify --entry.');
      if (!groups.length || weight + size > contextLimit) {
        groups.push([]);
        weight = 0;
      }
      groups.at(-1)!.push([file, id]);
      weight += size;
    }
    for (const group of groups) {
      const blobs = batch('--batch', group.map(([, id]) => id));
      let offset = 0;
      for (const [file, id] of group) {
        const end = blobs.indexOf(10, offset);
        const [actual, type, size] = blobs.toString('ascii', offset, end).split(' ');
        if (end < 0 || actual !== id || type !== 'blob' || Number(size) > limit)
          throw Error('Missing Git blob. Use a complete local checkout.');
        const text = sourceText(blobs.subarray(end + 1, end + 1 + Number(size)));
        offset = end + Number(size) + 2;
        if (text !== undefined) texts.set(file, text);
        else warnings.add('Skipped non-text source: ' + file);
      }
    }
    return texts;
  }
  const resolve = (ref: string) => {
    if (typeof ref !== 'string' || !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_./~^-]{0,199}$/u.test(ref) || ref.includes('..'))
      throw Error('Invalid Git revision');
    return git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
  };
  function tree(commit: string) {
    const paths = new Map<string, string>();
    for (const entry of git('ls-tree', '-rz', commit).split('\0')) {
      const m = /^100(?:644|755) blob ([\da-f]+)\t(.+)$/.exec(entry);
      if (m && eligible(m[2])) paths.set(m[2], m[1]);
      if (m && tutorial && !scope && asset(m[2])) pngs.set(m[2], m[1]);
    }
    return paths;
  }
  let files = new Map<string, string>(),
    local = new Map<string, NativeFile>();
  const data = new Map<string, NativeFile>(),
    changed = new Set<string>();
  let revision: string | undefined, baseRevision: string | undefined, diffHash: string | undefined;
  const diff = [
    'diff',
    '--no-textconv',
    '--no-ext-diff',
    '--no-renames',
    '--ignore-submodules=all',
    '--no-color',
  ];
  if (o.repo) {
    // The digest identifies a complete repository tree. A subdirectory would
    // return relative ls-tree paths but root-relative names from git diff.
    if (git('rev-parse', '--show-prefix').trim()) throw Error('Use the Git repository root for --repo.');
    if (whole) {
      revision = resolve(o.head ?? 'HEAD');
      files = tree(revision);
      diffHash = hash('tree:' + revision);
      for (const f of files.keys()) changed.add(f);
    } else if (scope) {
      if (!fs.lstatSync(o.repo).isDirectory())
        throw Error('Use the Git repository root for a local comparison.');
      baseRevision = resolve('HEAD');
      const result = localSelection({
        scope,
        root: fs.realpathSync.native(o.repo),
        baseRevision,
        head: tree(baseRevision),
        index: git('ls-files', '--stage', '-z', '--full-name'),
        eligible,
        read,
        warnings,
      });
      files = result.files;
      local = result.changes;
      diffHash = result.diffHash;
      for (const file of local.keys()) changed.add(file);
    } else {
      if (!o.base) throw Error('Select an explicit Git --base for Studio');
      baseRevision = resolve(o.base);
      revision = resolve(o.head ?? 'HEAD');
      diffHash = hash(JSON.stringify([baseRevision, revision]));
      files = tree(revision);
      for (const file of git(
        ...diff,
        '--diff-filter=AM',
        '--name-only',
        '-z',
        baseRevision,
        revision,
        '--',
      ).split('\0')) {
        if (files.has(file)) changed.add(file);
      }
    }
    if (o['diff-hash'] && diffHash !== o['diff-hash']) throw Error('Git change has moved. Review it again.');
    if (!changed.size) throw Error('No eligible native changes in this Git comparison');
  } else if (folder) {
    const root = fs.realpathSync(o.source);
    let total = 0,
      count = 0;
    function walk(rel: string) {
      for (const entry of fs
        .readdirSync(path.join(root, rel), { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
        if (++count > 40000) throw Error('Use a narrower source directory');
        const file = rel + entry.name;
        if (ignored.test(file + '/') || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          walk(file + '/');
          continue;
        }
        if (!entry.isFile() || (!eligible(file) && !asset(file))) continue;
        const abs = path.join(root, file),
          st = fs.lstatSync(abs);
        if (st.nlink !== 1 || st.size > (asset(file) ? 2 * 1024 * 1024 : limit)) {
          warnings.add('Skipped linked or oversized file');
          continue;
        }
        if ((total += st.size) > 96 * 1024 * 1024)
          throw Error('Use a smaller source directory or a Git checkout');
        const b = fs.readFileSync(abs);
        if (asset(file)) {
          pngs.set(file, abs);
          localImages.set(file, b);
          pngHashes.set(file, hash(b));
          continue;
        }
        const text = sourceText(b);
        if (text === undefined) continue;
        files.set(file, hash(b));
        changed.add(file);
        // A local snapshot can be larger than the independently bounded
        // evidence set. Admit it to that set through load(), just like Git.
        local.set(file, { file, text, added: [] });
      }
    }
    walk('');
    diffHash = hash(JSON.stringify([[...files], [...pngHashes]]));
  } else {
    const file = path.basename(o.source);
    if (!eligible(file)) throw Error('Use an iOS or Android source file');
    const text = readLocal(o.source);
    files.set(file, hash(text));
    changed.add(file);
    local.set(file, { file, text, added: [] });
  }
  const names = [...files.keys()].sort();
  const platforms = (['ios', 'android'] as const).filter((p) =>
    [...changed].some((f) => isSource(f, p) && !/(?:\.tsx|\.jsx|\.dart)$/i.test(f)),
  );
  let bytes = 0;
  function load(paths: string[]) {
    const unique = [...new Set(paths)].filter((file) => files.has(file) && !data.has(file));
    if (!unique.length) return;
    if (unique.length + data.size > 240)
      throw Error('Too many context files. Narrow the revision range or specify --entry.');
    const pending = new Map<string, string>();
    for (const file of unique) {
      const item = local.get(file);
      if (!item) {
        pending.set(file, files.get(file)!);
        continue;
      }
      bytes += Buffer.byteLength(item.text);
      if (bytes > contextLimit) throw Error('Native context exceeds 16 MiB. Narrow the selection.');
      data.set(file, item);
    }
    for (const [file, text] of read(pending, contextLimit - bytes)) {
      bytes += Buffer.byteLength(text);
      const added =
        !whole && changed.has(file)
          ? changedRows(git(...diff, '--unified=0', baseRevision!, revision!, '--', file))
          : [];
      data.set(file, { file, text, added });
    }
  }
  // Advisory indexing has its own byte budget. It cannot evict or populate the
  // verified 240-file reconstruction context. Only immutable snapshot IDs are read.
  function scan(paths: string[], visit: (file: string, text: string) => void) {
    const maxBytes = 48 * 1024 * 1024;
    let count = 0, bytes = 0;
    const wanted = paths.slice(0, 12000);
    const consume = (file: string, text: string) => {
      const size = Buffer.byteLength(text);
      if (bytes + size > maxBytes) return;
      bytes += size;
      count++;
      visit(file, uncomment(file, text));
    };
    const batchSize = 512;
    for (let i = 0; i < wanted.length && bytes < maxBytes; i += batchSize) {
      const chunk = wanted.slice(i, i + batchSize).filter(file => files.has(file) && !fixture.test(file));
      const pending = new Map<string, string>();
      for (const file of chunk)
        if (!data.has(file) && !local.has(file)) pending.set(file, files.get(file)!);
      const fetched = read(pending, maxBytes - bytes, true);
      for (const file of chunk) {
        const text = data.get(file)?.text ?? local.get(file)?.text ?? fetched.get(file);
        if (text !== undefined) consume(file, text);
      }
    }
    return { scanned: count, bytes, eligible: paths.length, partial: count < paths.length };
  }
  const rows = new Map<string, string[]>();
  function at(site: Site, p: Platform, allowTest = false) {
    if (
      !site ||
      !files.has(site.file) ||
      !platformPatterns[p].test(site.file) ||
      (!allowTest && fixture.test(site.file)) ||
      !Number.isInteger(site.line)
    )
      throw Error('Unknown source reference');
    load([site.file]);
    const item = data.get(site.file);
    if (item && !rows.has(site.file)) rows.set(site.file, uncomment(site.file, item.text).split(/\r?\n/));
    const row = rows.get(site.file)?.[site.line - 1];
    if (!row?.trim() || /^\s*(?:\/\/|\/\*|\*|<!--)/.test(row))
      throw Error('Missing source evidence at ' + site.file + ':' + site.line);
    return row;
  }
  function collect(p: Platform) {
    const all = names.filter((f) => isSource(f, p));
    let focus = all.filter((f) => changed.has(f) && !/(?:^|\/)values-[^/]+\/|\.lproj\//.test(f));
    if (o.entry) {
      focus = focus.filter((f) => matchesEntry(f, o.entry));
      if (focus.length !== 1) throw Error('Choose one changed --entry file from this comparison');
    }
    if (!focus.length) throw Error('Studio platform mismatch or no changed production sources for ' + p);
    if (focus.length > 100)
      throw Error('Large change. Select the changed UI with --entry or narrow the Git range');
    const proofs =
      p === 'android'
        ? names.filter((f) => changed.has(f) && /EspressoTest\.(kt|java)$/.test(f)).slice(0, 8)
        : [];
    const translations =
      p === 'android' && proofs.length
        ? all
            .filter(
              (f) =>
                /(?:^|\/)values-[a-z]{2}(?:-r[A-Z]{2})?\/strings\.xml$/.test(f) &&
                focus.some((g) => g.startsWith(f.split('/src/')[0] + '/src/')),
            )
            .slice(0, 12)
        : [];
    const resources = all.filter(
      (f) =>
        /(?:^|\/)values\/(?:strings|colors\w*|styles|dimens|values)\.xml$|(?:^|\/)(?:Info\.plist|build\.gradle(?:\.kts)?)$|(?:^|\/)(?:(?:Base|en)\.lproj\/)?Localizable\.(?:xc)?strings$/i.test(
          f,
        ) &&
        (!/\.lproj\//.test(f) || /(?:^|\/)(?:en|Base)\.lproj\//.test(f)),
    );
    const base = [...focus, ...proofs, ...translations, ...resources.slice(0, 36)];
    load(base);
    const normalize = (s: string) => s.toLowerCase().replaceAll('_', '');
    // Follow direct source references such as R.layout.*, FooBinding, UIKit controllers and SwiftUI views.
    let frontier = focus;
    const usable = new Set(base);
    for (let n = 0; n < 2; n++) {
      const symbols = new Set<string>();
      for (const f of frontier) {
        const item = data.get(f);
        if (!item || /(?:^|\/)values[^/]*\/|\.strings$/.test(f)) continue;
        for (const m of item.text.matchAll(/(?:\bR\.layout\.|@layout\/)(\w+)|\b([A-Z][\w]{3,})\b/g)) {
          const id = normalize((m[1] ?? m[2]).replace(/Binding$/, ''));
          symbols.add(id);
        }
      }
      const next = all
        .filter(
          (f) =>
            !usable.has(f) &&
            !/(?:^|\/)(?:values|layout-)|\.strings$|\.gradle/.test(f) &&
            symbols.has(normalize(path.parse(f).name)),
        )
        .sort((a, b) => Number(!a.endsWith('.xml')) - Number(!b.endsWith('.xml')));
      if (next.length > 40)
        warnings.add('Partial source context. Use --entry or grounded direction for related screens.');
      frontier = next.slice(0, 40);
      if (!frontier.length) break;
      frontier.forEach((f) => usable.add(f));
      load(frontier);
    }
    return [...usable].map((f) => data.get(f)).filter((v): v is NativeFile => !!v);
  }
  const evidence = o.repo
    ? { kind: 'git', revision, baseRevision, diffHash, ...(scope ? { scope } : {}) }
    : folder
      ? { kind: 'directory', sha256: diffHash }
      : { kind: 'source', file: names[0], sha256: files.get(names[0]) };
  return {
    platforms,
    whole: !!(whole || folder),
    select: (paths: string[]) => {
      load(paths);
      return paths.map((path) => data.get(path)).filter((x): x is NativeFile => !!x);
    },
    images: [...pngs.keys()],
    raster,
    scan,
    production: isSource,
    collect,
    at,
    evidence,
    warnings,
    changed,
    names,
    isAdded: (s: Site) => whole || !o.repo || !!data.get(s.file)?.added.includes(s.line),
    digest: diffHash ?? files.get(names[0])!,
  };
}
