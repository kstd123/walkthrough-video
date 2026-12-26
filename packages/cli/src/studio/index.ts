import path from 'node:path';
import type { Platform } from '../mobile/plan.ts';
import { matchesEntry, type Snapshot } from './snapshot.ts';
import type { Site } from './evidence.ts';
import { caption } from './validate.ts';

const normalize = (s: string) => s.normalize('NFKC').toLowerCase();
const compact = (s: string) => normalize(s).replace(/[^\p{L}\p{N}]/gu, '');
const resource = /(?:^|\/)values(?:-[^/]+)?\/[^/]+\.xml$|\.(?:xc)?strings$/i;
const action = /\b(?:Button|IconButton|Toggle|NavigationLink|onTapGesture|onClick|setOnClickListener|addTarget|IBAction|UIAction|onPressed|onLongPress|clickable|onPress|onSubmit|onChange|onItemSelected|onTouch)\b/i;
const navigation = /\b(?:navigate|showDialog|startActivity|present|pushViewController|navigationDestination|sheet|fullScreenCover|AlertDialog|BottomSheet|dismiss|PopupMenu)\b/;
const ignore = new Set('the how for from with this using please show make record tutorial walkthrough video feature ios android app git diff und der die das eine einen für mit wie ich anleitung zeige bitte erstellen 方法 操作 手順 教程 如何 展示 演示 一个 使用 这个 功能 视频 录制 源码 生成 から する して ください'.split(' '));

function terms(task: string, extra?: string) {
  if (extra !== undefined) caption(extra, 280);
  const words = new Set<string>();
  for (const term of extra?.split(/[,，、]/) ?? []) {
    const value = normalize(term.trim());
    if (value.length >= 2 || /\p{Script=Han}/u.test(value)) words.add(value);
  }
  const segmenter = new Intl.Segmenter('en', { granularity: 'word' });
  for (const text of [extra || '', task]) {
    const query = normalize(text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replaceAll('_', ' '));
    for (const { segment, isWordLike } of segmenter.segment(query)) {
      if (!isWordLike || ignore.has(segment) || segment.length < 2) continue;
      const cjk = /[\p{Script=Han}\p{Script=Katakana}]/u.test(segment);
      if (!cjk && segment.length < 3) continue;
      words.add(segment);
      // A short stem also catches compound identifiers and inflected German verbs.
      if (!cjk && segment.length > 6) words.add(segment.replace(/(?:ieren|ing|en|es|ed|s)$/, ''));
    }
  }
  return [...words].filter(Boolean).slice(0, 28);
}

type Match = {
  file: string;
  score: number;
  reasons: Map<string, { line?: number; source?: Site }>;
  symbols: Map<string, number>;
  links: Map<string, number>;
};

// Resolve only the immediate keys of the strings object. Catalog keys such as
// "strings", "de" or "localizations" can also occur as structural keys.
function catalog(text: string, hits: (s: string) => boolean, label: (id: string, value: string, line: number) => void) {
  let strings;
  try {
    strings = JSON.parse(text.replace(/^\ufeff/, ''))?.strings;
  } catch {
    return;
  }
  if (!strings || typeof strings !== 'object' || Array.isArray(strings)) return;
  const tokens = /"((?:\\.|[^"\\])*)"(?:\s*:\s*(\{))?|[{}\[\]]/g;
  let depth = 0, active = false, line = 1, offset = 0;
  const seen = new Set<string>();
  for (const match of text.matchAll(tokens)) {
    const first = match[0][0];
    if (first === '}' || first === ']') {
      if (--depth < 2) active = false;
      continue;
    }
    if (first === '{' || first === '[') { depth++; continue; }
    if (!match[2] || ++depth > 3) continue;
    const id = JSON.parse('"' + match[1] + '"');
    if (depth === 2) active = id === 'strings';
    if (depth !== 3 || !active || !Object.hasOwn(strings, id) || seen.has(id)) continue;
    seen.add(id);
    line += text.slice(offset, match.index).split('\n').length - 1;
    offset = match.index;
    if (hits(id)) { label(id, id, line); continue; }
    const stack = [strings[id]?.localizations];
    while (stack.length) {
      const entry = stack.pop();
      if (!entry || typeof entry !== 'object') continue;
      const value = entry.stringUnit?.value;
      if (typeof value === 'string' && hits(value)) { label(id, value, line); break; }
      for (const child of Object.values(entry)) if (child && typeof child === 'object') stack.push(child);
    }
  }
}

// A bounded, per-inspection index. Suggestions are never used as proof of a
// click or a state change. Return locations and reasons, not source snippets.
export function sourceIndex(snap: Snapshot, platform: Platform, task: string, extra?: string, entry?: string) {
  const words = terms(task, extra);
  const suffix = platform === 'ios'
    ? /\.(swift|m|mm|h|storyboard|xib|strings|xcstrings|tsx|jsx|dart)$/i
    : /\.(kt|java|xml|tsx|jsx|dart)$/i;
  const all = snap.names.filter(f => suffix.test(f));
  const files = all.filter(file => snap.production(file, platform));
  const items = new Map<string, Match>();
  const add = (item: Match, why: string, score: number, line?: number, source?: Site) => {
    if (item.reasons.has(why)) return;
    item.reasons.set(why, { line, source });
    item.score += score;
  };
  const hits = (value: string) => {
    const s = normalize(value);
    return words.some(word => s.includes(word));
  };
  for (const file of files) {
    const item: Match = { file, score: 0, reasons: new Map(), links: new Map(), symbols: new Map() };
    if (entry && matchesEntry(file, entry)) add(item, 'entry', 150);
    if (hits(path.parse(file).name)) add(item, 'filename', 30);
    if (!snap.whole && snap.changed.has(file)) add(item, 'diff', 17);
    items.set(file, item);
  }
  const priority = (file: string) => items.get(file)!.score + (resource.test(file) ? 10 : 0);
  files.sort((a, b) => priority(b) - priority(a));
  const keys = new Map<string, Site[]>();
  let references = 0;
  let clipped = false;
  const scan = snap.scan(files, (file, text) => {
    const row = items.get(file)!;
    // Resource IDs, generated binding names and layout names are not unique
    // across Gradle modules. Keep case-sensitive keys for iOS and Android.
    const scope = platform === 'android' ? file.split('/src/').slice(0, -1).join('/src/') : '';
    const key = (id: string) => scope + '\0' + id;
    const remember = (map: Map<string, number>, id: string, n: number) => {
      if (map.has(id)) return;
      if (map.size >= 128 || references >= 180000) { clipped = true; return; }
      references++;
      map.set(id, n);
    };
    const label = (id: string, value: string, line: number) => {
      if (!hits(value) && !hits(id)) return;
      add(row, 'translation', 36, line);
      if (keys.size >= 4096) { clipped = true; return; }
      const loc = keys.get(key(id)) ?? [];
      if (loc.length < 4) loc.push({ file, line });
      keys.set(key(id), loc);
    };
    if (resource.test(file)) {
      if (/\.xcstrings$/i.test(file)) {
        catalog(text, hits, label);
      } else {
        const pattern = /\.xml$/i.test(file)
          ? /<string\s+[^>]*?\bname\s*=\s*["']([^"']+)["'][^>]*(?<!\/)>([\s\S]*?)<\/string>/g
          : /"([^"\n]+)"\s*=\s*"((?:\\.|[^"\\])*)"\s*;/g;
        let offset = 0, line = 1;
        for (const m of text.matchAll(pattern)) {
          line += text.slice(offset, m.index).split('\n').length - 1;
          offset = m.index;
          label(m[1], m[2], line);
        }
      }
      return;
    }
    if (/(?:^|\/)layout[^/]*\/\w+\.xml$/.test(file))
      remember(row.symbols, 'layout:' + key(compact(path.parse(file).name)), 1);
    for (const [i, line] of text.split('\n').entries()) {
      if (!line.trim() || /^\s*(?:\/\/|\/\*|\*|<!--)/.test(line)) continue;
      if (line.length > 8192) { clipped = true; continue; }
      const n = i + 1;
      if (action.test(line)) add(row, 'control', 9, n);
      if (navigation.test(line)) add(row, 'navigation', 5, n);
      if (hits(line)) {
        add(row, 'identifier', 13, n);
        for (const m of line.matchAll(/["'\x60]([^"'\x60]{1,240})["'\x60]/g))
          if (hits(m[1])) add(row, 'label', 23, n);
      }
      for (const m of line.matchAll(/(?:\bR\.string\.|@string\/)(\w+)|(?:NSLocalizedString|localized\s*:|String\s*\(\s*localized\s*:|Text|Button|Label|LocalizedStringKey)\s*\(?\s*@?"([^"]{1,160})"/g))
        remember(row.links, 'label:' + key(m[1] || m[2]), n);
      for (const m of line.matchAll(/\b(?:struct|class|interface|enum|func|fun)\s+(\w{4,})/g))
        remember(row.symbols, 'code:' + m[1], n);
      for (const m of line.matchAll(/\b([A-Z][A-Za-z0-9]{3,}|[a-z]\w{3,}(?=\s*\())\b/g))
        remember(row.links, 'code:' + m[1], n);
      for (const m of line.matchAll(/(?:\bR\.layout\.|@layout\/)(\w+)|\b(\w+)Binding\b/g))
        remember(row.links, 'layout:' + key(compact(m[1] || m[2])), n);
      for (const m of line.matchAll(/@\+id\/(\w+)/g)) remember(row.symbols, 'id:' + key(compact(m[1])), n);
      for (const m of line.matchAll(/\bR\.id\.(\w+)|\b(?:binding|viewBinding)\.(\w+)/g))
        remember(row.links, 'id:' + key(compact(m[1] || m[2])), n);
    }
  });

  const definitions = new Map<string, Site[]>();
  for (const item of items.values()) {
    for (const [symbol, line] of item.symbols) {
      const entries = definitions.get(symbol) ?? [];
      if (entries.length < 5) entries.push({ file: item.file, line });
      definitions.set(symbol, entries);
    }
    for (const [name, line] of item.links) {
      if (!name.startsWith('label:')) continue;
      const translation = keys.get(name.slice(6))?.[0];
      if (translation) add(item, 'localized-control', 54, line, translation);
    }
  }
  const strong = new Set([...items.values()].filter(r => r.score >= 17).map(r => r.file));
  for (const item of items.values()) {
    for (const [name, line] of item.links) {
      const targets = definitions.get(name);
      if (!targets || targets.length > 4) continue;
      for (const target of targets) {
        if (target.file === item.file) continue;
        if (strong.has(target.file)) add(item, 'uses-match', 25, line, target);
        if (strong.has(item.file))
          add(items.get(target.file)!, 'referenced-by-match', 20, target.line, { file: item.file, line });
      }
    }
  }
  const ranked = [...items.values()].sort((a, b) => b.score - a.score);
  const sources = ranked.slice(0, 150).map(item => item.file);
  const matches = ranked.filter(r => r.score > 0).slice(0, 24).map(r => ({
    file: r.file,
    score: r.score,
    signals: [...r.reasons].map(([reason, location]) => ({ reason, ...location })),
  }));
  return {
    sources, sourceCount: all.length,
    index: { ...scan, clipped, returned: sources.length, matches },
    next: 'Use matches only as leads. Check the UI, action, handler and result at this digest. ' +
      'Retry with --terms "translated label,identifier" or --entry FILE when necessary. ' +
      'For custom or multi-step flows, supply a private source-grounded --recipe FILE.',
  };
}
