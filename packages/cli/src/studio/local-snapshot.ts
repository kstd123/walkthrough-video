import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hash } from '../common.ts';
import type { NativeFile } from './evidence.ts';

export const sourceLimit = 512 * 1024;
export const contextLimit = 16 * 1024 * 1024;
export function sourceText(bytes: Buffer) {
  if (bytes.includes(0) || !isUtf8(bytes)) return;
  const text = bytes.toString('utf8');
  return /[\x01-\x08\x0e-\x1f\x7f]/.test(text) ? undefined : text;
}

// Only paths already present as ordinary stage-zero entries in the index can
// reach this function. Check every directory before opening the final file.
function tracked(root: string, name: string, remaining: number) {
  const parts = name.split('/');
  if (parts.some((p) => !p || p.startsWith('.') || /[\\:\0]/.test(p))) return;
  let absolute = root;
  for (const part of parts.slice(0, -1)) {
    absolute = path.join(absolute, part);
    if (!fs.lstatSync(absolute, { throwIfNoEntry: false })?.isDirectory()) return;
  }
  absolute = path.join(absolute, parts.at(-1)!);
  const st = fs.lstatSync(absolute, { throwIfNoEntry: false });
  if (!st?.isFile() || st.nlink !== 1 || st.size > sourceLimit) return;
  if (st.size > remaining)
    throw Error('Working source scan exceeds 256 MiB. Use --staged or commit references.');
  const fd = fs.openSync(
    absolute,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const stable = () => {
      const now = fs.fstatSync(fd);
      if (
        now.dev !== st.dev ||
        now.ino !== st.ino ||
        now.nlink !== 1 ||
        now.size !== st.size ||
        now.mtimeMs !== st.mtimeMs ||
        now.ctimeMs !== st.ctimeMs ||
        fs.realpathSync.native(absolute) !== absolute
      )
        throw Error('Working source changed during inspection. Run it again.');
    };
    stable();
    const bytes = Buffer.alloc(st.size);
    for (let offset = 0; offset < st.size; ) {
      const n = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!n) throw Error('Working source changed during inspection. Run it again.');
      offset += n;
    }
    stable();
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

function blobId(bytes: Buffer, oid: string) {
  return createHash(oid.length === 40 ? 'sha1' : 'sha256')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex');
}

// Myers' shortest edit script, retaining only insertion positions in the new
// text. No working-tree Git diff, .gitattributes filters or temporary files.
function additions(before: string, after: string, budget: { steps: number }) {
  function lines(text: string) {
    const rows = text.replaceAll('\r\n', '\n').split('\n');
    if (rows.at(-1) === '') rows.pop();
    return rows;
  }
  const a = lines(before),
    b = lines(after);
  let offset = 0,
    n = a.length,
    m = b.length;
  while (offset < n && offset < m && a[offset] === b[offset]) offset++;
  while (n > offset && m > offset && a[n - 1] === b[m - 1]) {
    n--;
    m--;
  }
  n -= offset;
  m -= offset;
  if (!m) return [];
  if (!n) return Array.from({ length: m }, (_, i) => offset + i + 1);

  // Bound memory for generated sources or whole-file rewrites. Never fall
  // back to treating unverified unchanged UI as part of the change.
  const trace: Int32Array[] = [];
  function insert(d: number, k: number) {
    const prev = trace[d - 1];
    return k === 0 || (k < d && prev[k - 1] < prev[k]);
  }
  let comparisons = 0;
  for (let d = 0; d <= Math.min(n + m, 1800); d++) {
    budget.steps -= d + 1;
    if (budget.steps < 0)
      throw Error('Local diff is too complex. Narrow the change or use commit references.');
    const frontier = new Int32Array(d + 1);
    trace.push(frontier);
    for (let k = 0; k <= d; k++) {
      let x = d === 0 ? 0 : insert(d, k) ? trace[d - 1][k] : trace[d - 1][k - 1] + 1;
      let y = x - (2 * k - d);
      while (x < n && y < m && a[offset + x] === b[offset + y]) {
        if (++comparisons > 5000000) return;
        if (--budget.steps < 0)
          throw Error('Local diff is too complex. Narrow the change or use commit references.');
        x++;
        y++;
      }
      frontier[k] = x;
      if (x < n || y < m) continue;
      const added: number[] = [];
      for (let depth = d; depth > 0; depth--) {
        if (insert(depth, k)) added.push(offset + trace[depth - 1][k] - 2 * k + depth);
        else k--;
      }
      return added.reverse();
    }
  }
}

type Reader = (items: Map<string, string>, limit: number) => Map<string, string>;
type Selection = {
  scope: 'staged' | 'working';
  root: string;
  baseRevision: string;
  head: Map<string, string>;
  index: string;
  eligible: (name: string) => boolean;
  read: Reader;
  warnings: Set<string>;
};

export function localSelection({
  scope,
  root,
  baseRevision,
  head,
  index,
  eligible,
  read,
  warnings,
}: Selection) {
  const files = new Map<string, string>(),
    pending = new Map<string, string>(),
    work = new Map<string, string>();
  let remaining = 256 * 1024 * 1024,
    changedBytes = 0,
    scanned = 0;
  for (const entry of index.split('\0')) {
    const m = /^100(?:644|755) ([\da-f]+) ([0-3])\t(.+)$/.exec(entry);
    if (!m || !eligible(m[3])) continue;
    const [, oid, stage, file] = m;
    if (stage !== '0') throw Error('Resolve unmerged native files before inspecting local changes.');
    if (++scanned > 40000) throw Error('Too many tracked native files. Use commit references.');
    let current = oid;
    const base = head.get(file);
    if (scope === 'working') {
      const bytes = tracked(root, file, remaining);
      if (!bytes) {
        warnings.add('Some missing, linked or oversized working sources were excluded.');
        continue;
      }
      remaining -= bytes.length;
      const text = sourceText(bytes);
      if (text === undefined) {
        warnings.add('Some non-text working sources were excluded.');
        continue;
      }
      current = blobId(bytes, oid);
      // Ignore checkout line-ending differences without applying clean filters.
      if (
        base &&
        current !== base &&
        text.includes('\r\n') &&
        blobId(Buffer.from(text.replaceAll('\r\n', '\n')), oid) === base
      )
        current = base;
      if (current !== base) {
        changedBytes += bytes.length;
        if (changedBytes > contextLimit)
          throw Error('Changed working sources exceed 16 MiB. Narrow the selection.');
        work.set(file, text);
      }
    }
    files.set(file, current);
    if (current !== base) pending.set(file, current);
  }
  if (pending.size > 240) throw Error('Too many changed native files. Narrow the selection.');
  const current = scope === 'working' ? work : read(pending, contextLimit);
  const old = new Map<string, string>();
  for (const file of current.keys()) if (head.has(file)) old.set(file, head.get(file)!);
  const original = read(old, contextLimit);
  const changes = new Map<string, NativeFile>();
  const budget = { steps: 32 * 1024 * 1024 };
  for (const file of pending.keys()) {
    const text = current.get(file);
    const prior = old.has(file) ? original.get(file) : '';
    if (text === undefined || prior === undefined) {
      files.delete(file);
      warnings.add('Some unavailable or non-text changes were excluded.');
      continue;
    }
    const added = additions(prior, text, budget);
    if (!added) {
      files.delete(file);
      warnings.add('Skipped a complex local rewrite: ' + file);
      continue;
    }
    changes.set(file, { file, text, added });
  }
  const diffHash = hash(JSON.stringify([scope, baseRevision, [...files]]));
  return { files, changes, diffHash };
}
