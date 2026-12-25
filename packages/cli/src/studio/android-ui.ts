import type { NativeFile, Site, UI, Transition, Extraction } from './evidence.ts';
import { sensitive } from '../mobile/plan.ts';

// Read source as data. Annotations, comments, debug strings and resource tables
// are not on-screen text unless a supported UI call actually references them.
type Token = { v: string; line: number; literal?: string; end: number; parent: number };

function tokenize(source: string) {
  const tokens: Token[] = [],
    stack: number[] = [];
  const lex = /\/\*|\/\/[^\n]*|"""|["'\x60]|[a-zA-Z_]\w*|0x[\da-fA-F_]+|\d+(?:\.\d+)?|\n|::|->|==|!=|[^\s]/g;
  let line = 1,
    m: RegExpExecArray | null;
  while ((m = lex.exec(source))) {
    let v = m[0],
      literal: string | undefined;
    const first = line;
    if (v === '\n') {
      line++;
      continue;
    }
    if (v.startsWith('//')) continue;
    if (v === '/*') {
      // Kotlin permits nested comments.
      const comment = /\/\*|\*\//g;
      let level = 1;
      comment.lastIndex = lex.lastIndex;
      let c;
      while (level && (c = comment.exec(source))) level += c[0] === '/*' ? 1 : -1;
      if (level) break;
      line += (source.slice(lex.lastIndex, comment.lastIndex).match(/\n/g) || []).length;
      lex.lastIndex = comment.lastIndex;
      continue;
    }
    if (v === '"""' || v === '"' || v === "'" || v === '\x60') {
      const start = lex.lastIndex;
      let at = start;
      while (at < source.length && !source.startsWith(v, at)) {
        if (source[at] === '\n') line++;
        at += source[at] === '\\' && v !== '"""' ? 2 : 1;
      }
      if (at >= source.length) break;
      lex.lastIndex = at + v.length;
      const raw = source.slice(start, at);
      if (v[0] === '"' && !/\$[\w{]/.test(raw)) literal = raw.replace(/\\(["'\\])/g, '$1');
      v = '';
    }
    const i = tokens.length;
    if (v === ')' || v === '}' || v === ']') {
      const start = stack.at(-1);
      if (start !== undefined && '({['.indexOf(tokens[start].v) === ')}]'.indexOf(v)) {
        tokens[start].end = i;
        stack.pop();
      }
    }
    tokens.push({ v, line: first, literal, end: i, parent: stack.at(-1) ?? -1 });
    if (v === '(' || v === '{' || v === '[') stack.push(i);
  }
  // @Preview declarations are IDE fixtures, even under the main source set.
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].v !== 'Preview' || !['@', '.'].includes(tokens[i - 1].v)) continue;
    for (let j = i + 1; j < tokens.length && j < i + 60; j++) {
      if (tokens[j].v === '{') break;
      if (tokens[j].v !== 'fun' || tokens[j + 2]?.v !== '(') continue;
      const body = tokens[j + 2].end + 1;
      if (tokens[body]?.v === '{') {
        const stop = tokens[body].end;
        for (let n = j; n <= stop; n++) tokens[n].v = '';
        i = stop;
      }
      break;
    }
  }
  return tokens;
}

function entities(text: string) {
  return text
    .replace(/&(amp|apos|quot|lt|gt|#[0-9]+|#x[\da-fA-F]+);/g, (_, v: string) => {
      if (v[0] === '#') {
        const n = v[1] === 'x' ? parseInt(v.slice(2), 16) : Number(v.slice(1));
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      }
      return ({ amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' } as Record<string, string>)[v];
    })
    .replace(/\\(["'])/g, '$1')
    .trim();
}
type Tag = {
  name: string;
  line: number;
  end: number;
  attrs: Record<string, string>;
  parent: number;
  body: string;
};
function changedSite(start: number, end: number, added: Set<number>) {
  if (added.size) for (let line = start; line <= end; line++) if (added.has(line)) return line;
  return start;
}
function tags(s: string, added: Set<number>) {
  const items: Tag[] = [],
    stack: number[] = [];
  if (/<!DOCTYPE/i.test(s)) return items;
  const scan = /<!--|<!\[CDATA\[|<\/?[\w.$:-]+/g;
  let m: RegExpExecArray | null,
    offset = 0,
    line = 1;
  while ((m = scan.exec(s))) {
    const head = m[0],
      parent = stack.at(-1) ?? -1;
    if (parent >= 0) items[parent].body += s.slice(offset, m.index);
    line += (s.slice(offset, m.index).match(/\n/g) || []).length;
    let at = scan.lastIndex;
    if (head === '<!--' || head === '<![CDATA[') {
      const close = s.indexOf(head === '<!--' ? '-->' : ']]>', at);
      if (close < 0) break;
      if (parent >= 0 && head !== '<!--') items[parent].body += s.slice(at, close);
      at = close + 3;
    } else {
      const open = line;
      let quote = '';
      while (at < s.length) {
        const ch = s[at++];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
      }
      if (s[at - 1] !== '>') break;
      const tag = s.slice(m.index, at);
      const end = open + (tag.match(/\n/g) || []).length;
      if (head[1] === '/') {
        if (parent >= 0) {
          const item = items[parent];
          item.end = end;
          stack.pop();
          if (item.parent >= 0 && items[item.parent].name !== 'resources')
            items[item.parent].body += item.body;
        }
      } else {
        const attrs: Record<string, string> = Object.create(null);
        for (const [, key, , value] of tag.matchAll(/([\w.:-]+)\s*=\s*(["'])([\s\S]*?)\2/g))
          attrs[key] = entities(value);
        // Attribute-only diffs often leave the opening tag on an unchanged line.
        const site = changedSite(open, end, added);
        const id = items.push({ name: head.slice(1), line: site, end, attrs, parent, body: '' }) - 1;
        if (!tag.endsWith('/>')) stack.push(id);
      }
    }
    line += (s.slice(m.index, at).match(/\n/g) || []).length;
    offset = scan.lastIndex = at;
  }
  return items;
}

type Label = { text: string; resource?: Site };
type Resource = Site & { value: string };
const safe = (v?: string) =>
  v &&
  v.length <= 150 &&
  !sensitive.test(v.normalize('NFKC')) &&
  !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>{}]|(?:https?|file|data|javascript):|\\[nut]|%\d*\$?[sdif]|[a-z\d_-]{40,}/iu.test(
    v.normalize('NFKC'),
  );
const key = (name?: string) => name?.replace(/_/g, '').toLowerCase();
const stem = (file: string) => file.split('/').pop()!.split('.')[0];
const moduleOf = (file: string) => file.match(/^(.*?)\/src\//)?.[1] || '';
const idOf = (s?: string) => s?.match(/^@\+?id\/([\w.]+)$/)?.[1];
function tint(s?: string) {
  const hex = s?.replace(/^0x/i, '#').replaceAll('_', '');
  if (!hex || !/^#(?:[a-f\d]{3}|[a-f\d]{6}|ff[a-f\d]{6})$/i.test(hex)) return;
  return (
    hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : '#' + hex.slice(-6)
  ).toLowerCase();
}
function resources(files: NativeFile[]) {
  const map = new Map<string, Resource[]>(),
    layouts = new Map<string, Tag[]>();
  const displayed = new Map<string, Site[]>();
  const colors: string[] = [];
  for (const { file, text, added } of files) {
    if (
      !file.endsWith('.xml') ||
      isTest.test(file) ||
      /(?:^|\/)res\/(?:drawable|mipmap|anim|color|navigation|xml|font)[^/]*\/|AndroidManifest\.xml/.test(file)
    )
      continue;
    const qualified = /(?:^|\/)values-[^/]+\//.test(file);
    const changes = new Set(added);
    const nodes = tags(text, changes);
    if (nodes[0]?.name !== 'resources') {
      if (!qualified) layouts.set(file, nodes);
      continue;
    }
    for (const tag of nodes) {
      const name = tag.attrs.name;
      if (!['string', 'color', 'dimen'].includes(tag.name) || !name || tag.parent !== 0) continue;
      const k = tag.name + '/' + name;
      const value = entities(tag.body);
      const line = changedSite(tag.line, tag.end, changes);
      if (tag.name === 'string' && safe(value)) {
        const list = displayed.get(value) || [];
        list.push({ file, line });
        displayed.set(value, list);
      }
      if (qualified) continue;
      if (tag.name === 'color' && tint(value)) colors.push(tint(value)!);
      const entry = { file, line, value };
      const all = map.get(k) || [];
      all.push(entry);
      map.set(k, all);
    }
  }
  function lookup(file: string, k: string, depth = 0): Resource | undefined {
    if (depth > 6) return;
    const all = map.get(k) || [];
    const local = all.filter((r) => moduleOf(r.file) === moduleOf(file));
    const matches = local.length ? local : all;
    const hit = matches[0];
    if (!hit || matches.some((r) => r.value !== hit.value)) return;
    return hit.value.startsWith('@') ? lookup(hit.file, hit.value.slice(1), depth + 1) : hit;
  }
  function label(file: string, v?: string): Label | undefined {
    if (!v || v.startsWith('?')) return;
    if (!v.startsWith('@')) return safe(v) ? { text: v } : undefined;
    if (!v.startsWith('@string/')) return;
    const ref = lookup(file, v.slice(1));
    return ref && safe(ref.value)
      ? { text: ref.value, resource: { file: ref.file, line: ref.line } }
      : undefined;
  }
  function color(file: string, v?: string) {
    return tint(v?.startsWith('@color/') ? lookup(file, v.slice(1))?.value : v);
  }
  return {
    label,
    color,
    colors,
    layouts,
    lookup,
    displayed,
    linked: new Map<string, Set<string>>(),
    listeners: new Map<UI, Site>(),
  };
}
type Table = ReturnType<typeof resources>;
function xmlElements(file: string, nodes: Tag[], table: Table) {
  const out: UI[] = [];
  // Only expose XML defaults, scoped to a single row. Runtime state is unknown.
  const radios = new Map<number, boolean[]>();
  for (const node of nodes) {
    const image = node.attrs['android:src'] || node.attrs['app:srcCompat'];
    const pattern = image?.match(/(?:^|_)radio_(selected|unselected|checked|unchecked)$/i);
    if (!pattern) continue;
    const list = radios.get(node.parent) || [];
    list.push(!pattern[1].toLowerCase().startsWith('un'));
    radios.set(node.parent, list);
  }
  for (const tag of nodes) {
    const a = tag.attrs;
    const view = tag.name.split('.').pop()!;
    const id = idOf(a['android:id']);
    const value = a['android:text'] || a['android:hint'] || a['android:title'] || a['app:title'];
    const label = table.label(file, value);
    const icon = (a['android:src'] || a['app:srcCompat'] || a['android:icon'])?.match(
      /^@(?:drawable|mipmap)\/([\w.]+)$/,
    )?.[1];
    const slider = /(?:SeekBar|Slider)$/.test(view);
    if (!label && !icon && !(slider && id)) continue;
    const size = a['android:textSize'];
    const fontSize = parseFloat(
      size?.startsWith('@dimen/') ? table.lookup(file, size.slice(1))?.value || '' : size,
    );
    const switchView = /Switch|CheckBox|RadioButton/.test(view);
    const button =
      /Button|Chip$|^item$/.test(view) || a['android:clickable'] === 'true' || !!a['android:onClick'];
    const kind: UI['kind'] = switchView
      ? 'switch'
      : button
        ? 'button'
        : slider || /EditText|InputLayout/.test(view)
          ? 'input'
          : /Toolbar/.test(view) || fontSize >= 21 || /title/i.test(id || '')
            ? 'title'
            : label
              ? 'text'
              : 'icon';
    let hidden: string | undefined, container: string | undefined, group: string | undefined;
    const checked = a['android:checked'] ?? a['android:selected'];
    const selected =
      checked === 'true'
        ? true
        : checked === 'false'
          ? false
          : label
            ? unique(radios.get(tag.parent) || [])
            : undefined;
    let bg: string | undefined,
      clickable = false,
      inToolbar = false;
    let depth = 0;
    for (let cur: Tag | undefined = tag; cur && depth++ < 64; cur = nodes[cur.parent]) {
      const attrs = cur.attrs;
      clickable ||= attrs['android:clickable'] === 'true' || !!attrs['android:onClick'];
      inToolbar ||= /Toolbar|(?:^|_)top_bar$/i.test(idOf(attrs['android:id']) || cur.name);
      if (/^(?:gone|invisible)$/.test(attrs['android:visibility']))
        hidden = idOf(attrs['android:id']) || 'hidden';
      if (cur !== tag) {
        if (container) group ??= idOf(attrs['android:id']);
        else container = idOf(attrs['android:id']);
      }
      bg ??= table.color(
        file,
        attrs['android:backgroundTint'] || attrs['app:backgroundTint'] || attrs['android:background'],
      );
    }
    out.push({
      file,
      line: tag.line,
      kind: kind !== 'text' ? kind : clickable ? 'row' : inToolbar ? 'title' : 'text',
      id,
      container: container || stem(file),
      group,
      selected,
      text: label?.text || '',
      resource: label?.resource,
      icon,
      background: bg,
      color: table.color(file, a['android:textColor']),
      fontSize: fontSize || undefined,
      bold: a['android:textStyle']?.includes('bold'),
      condition: hidden,
    });
  }
  return out;
}
function unique<T>(values: T[]) {
  return values.length === 1 ? values[0] : undefined;
}
function sourceUI(
  file: string,
  ts: Token[],
  added: Set<number>,
  table: Table,
  xml: UI[],
  elements: UI[],
  transitions: Transition[],
) {
  const v = (i: number) => ts[i]?.v;
  const end = (i: number) => ts[i]?.end ?? i;
  const site = (i: number) => ({ file, line: ts[i].line });
  const methods = functions(ts);
  const bodies = new Set(methods.values());
  function scope(i: number) {
    for (let p = ts[i]?.parent, level = 0; p >= 0 && level < 64; p = ts[p].parent, level++)
      if (bodies.has(p)) return p;
    return -1;
  }
  const literals = new Map<string, Label>();
  const ids = new Map<string, string>();
  const buttonNames = new Set<string>(),
    layouts = table.linked.get(stem(file)) || new Set<string>();
  const controlled = new Set<string>();
  const local: UI[] = [];
  const lists = new Map<string, string[]>();
  const assignments = new Map<number, UI>();
  const actions: { start: number; stop: number; name?: string; ui?: UI }[] = [];
  const dialogs = new Map<number, UI>();
  const routes = new Map<string, UI[]>();
  const initialLabels = new Map<UI, UI>();
  const owners = new Map<UI, number>();
  const state = new Map<string, boolean>();
  const add = (ui: UI) => {
    local.push(ui);
    elements.push(ui);
    return ui;
  };
  function literal(i: number, depth = 0): Label | undefined {
    if (depth > 5 || !ts[i]) return;
    if (v(i + 1) === '+' || v(i + 1) === '?') return;
    if (ts[i].literal !== undefined) return table.label(file, ts[i].literal?.trim());
    if (v(i) === 'R' && v(i + 1) === '.' && v(i + 2) === 'string' && v(i + 3) === '.' && v(i + 5) !== '+')
      return table.label(file, '@string/' + v(i + 4));
    if (/^(?:getString|getText|stringResource)$/.test(v(i)) && v(i + 1) === '(')
      return v(end(i + 1) + 1) === '+' ? undefined : literal(i + (v(i + 3) === '=' ? 4 : 2), depth + 1);
    if (v(i + 1) === '.' && /^(?:getString|getText)$/.test(v(i + 2))) return literal(i + 2, depth + 1);
    return literals.get(scope(i) + ':' + v(i)) || literals.get('-1:' + v(i));
  }
  function between(a: number, b: number, pred: (i: number) => boolean) {
    for (let i = a; i < b && i < ts.length; i++) if (pred(i)) return i;
    return -1;
  }
  function named(a: number, b: number, name: string) {
    return between(a, b, (i) => v(i) === name && v(i + 1) === '=');
  }
  const matching = (name?: string) => {
    if (!name) return;
    const target = key(ids.get(name) || name);
    const list = xml.filter((l) => key(l.id) === target || (l.text && key(l.container) === target));
    const linked = list.filter((l) => layouts.has(key(stem(l.file))!) && moduleOf(l.file) === moduleOf(file));
    const known = linked.length ? linked : layouts.size ? [] : list;
    return unique(known.filter((l) => key(l.id) === target)) || unique(known);
  };
  function condition(i: number) {
    // A control may be guarded by "if (on) Text(...)" or a surrounding block.
    for (let level = 0, p = i; p >= 0 && level < 32; level++, p = ts[p].parent) {
      if ((p === i || v(p) === '{') && v(p - 1) === ')') {
        for (let j = p - 2; j >= Math.max(0, p - 48); j--) {
          if (v(j) === '(' && end(j) === p - 1) {
            if (v(j - 1) === 'if' || v(j - 1) === 'AnimatedVisibility') {
              const first = v(j + 1) === 'visible' && v(j + 2) === '=' ? j + 3 : j + 1;
              const comma = between(first, p - 1, (n) => ts[n].parent === j && v(n) === ',');
              return ts
                .slice(first, comma < 0 ? p - 1 : comma)
                .map((t) => t.v)
                .join('');
            }
            break;
          }
        }
      }
    }
  }
  function ref(i: number, type: string) {
    return v(i) === 'R' && v(i + 1) === '.' && v(i + 2) === type && v(i + 3) === '.' ? v(i + 4) : undefined;
  }
  // Follow a uniquely named local click handler one level to find a route.
  // A route alone never supplies the text for the destination.
  function dispatch(start: number, stop: number) {
    const route = (i: number) => v(i + 1) === '(' && /^(?:navigate|startActivity|open[A-Z]\w*)$/.test(v(i));
    const direct = between(start, stop, route);
    if (direct >= 0) return direct;
    for (let i = start; i < stop; i++) {
      if (v(i + 1) !== '(' || v(i - 1) === '.') continue;
      const body = methods.get(v(i));
      if (body !== undefined) {
        const pos = between(body + 1, end(body), route);
        if (pos >= 0) return pos;
      }
    }
    return -1;
  }

  // Resolve bindings before finding listeners. Layout inflation and callbacks
  // need not appear in declaration order.
  function indexBindings() {
    for (let i = 0; i < ts.length; i++) {
      if ((v(i) === 'var' || v(i) === 'val') && ['by', '='].includes(v(i + 2))) {
        const init = between(
          i + 3,
          i + 13,
          (j) => v(j) === 'mutableStateOf' && v(j + 1) === '(' && ts[j].line <= ts[i].line + 1,
        );
        if (init >= 0 && ['true', 'false'].includes(v(init + 2)))
          state.set(scope(i) + ':' + v(i + 1), v(init + 2) === 'true');
      }
      if (v(i) === '=' && v(i - 1)) {
        if (['listOf', 'arrayOf', 'mutableListOf'].includes(v(i + 1)) && v(i + 2) === '(') {
          const refs: string[] = [];
          for (let j = i + 3; j < end(i + 2); j++) {
            const id = ref(j, 'id');
            if (id) refs.push(id);
          }
          if (refs.length) lists.set(v(i - 1), refs);
        } else {
          const id = between(i + 1, i + 19, (j) => !!ref(j, 'id') && ts[j].line - ts[i].line < 3);
          if (
            id > 0 &&
            between(i + 1, id, (j) => v(j) === 'findViewById') > 0 &&
            between(i + 1, id, (j) => v(j) === '=') < 0
          )
            ids.set(v(i - 1), v(id + 4));
        }
        if (v(i - 2) === 'val' || v(i - 2) === 'String') {
          const val = literal(i + 1);
          if (val) literals.set(scope(i) + ':' + v(i - 1), val);
        }
        if (v(i - 2)?.endsWith('Button') || v(i + 2)?.endsWith('Button')) buttonNames.add(v(i - 1));
      }
    }
  }

  function indexListeners() {
    for (let i = 0; i < ts.length; i++) {
      if (/^setOn(?:Click|CheckedChange)Listener$/.test(v(i)) && v(i - 1) === '.') {
        const start = i + 1,
          stop = end(start);
        if (stop <= start) continue;
        const owner = ts[i].parent;
        if (v(owner - 1) === 'forEach' && v(owner + 2) === '->' && v(owner + 1) === v(i - 4)) {
          const members = lists.get(v(owner - 3));
          const labels = new Set(members?.map(matching).filter((item): item is UI => !!item?.text));
          for (const ui of labels) {
            if (!ui.container || !members?.includes(ui.container)) continue;
            actions.push({ start, stop, ui });
          }
          continue;
        }
        let name = v(i - 2);
        if (name === ')') {
          const pos = between(
            Math.max(0, i - 20),
            i,
            (j) => !!ref(j, 'id') && v(j + 5) === ')' && j + 5 === i - 2,
          );
          name = pos < 0 ? '' : v(pos + 4);
        }
        if (!name) continue;
        actions.push({ start, stop, name });
        controlled.add(name);
      }
    }
    for (const [path, nodes] of table.layouts) {
      if (!layouts.has(key(stem(path))!) || moduleOf(path) !== moduleOf(file)) continue;
      for (const tag of nodes) {
        const start = methods.get(tag.attrs['android:onClick']);
        if (start === undefined) continue;
        const ui = unique(xml.filter((e) => e.file === path && e.line === tag.line && e.text));
        if (ui) actions.push({ start, stop: end(start), ui });
      }
    }
  }

  // A discrete slider needs both a visible heading and an explicit mapping
  // from its state description to an ordered resource list.
  function seekBar(i: number, stop: number) {
    const slider = matching(v(i - 2));
    if (!slider?.id || slider.kind !== 'input') return;
    const tag = table.layouts.get(slider.file)?.find((t) => idOf(t.attrs['android:id']) === slider.id);
    const label = table.label(slider.file, tag?.attrs['android:contentDescription']);
    const max = Number(tag?.attrs['android:max']);
    if (!label || !Number.isInteger(max) || max < 1 || max > 12) return;
    const title = unique(xml.filter((m) => m.text === label.text && m.file === slider.file));
    const choices = unique(
      [...lists]
        .filter(([name]) =>
          ts.some(
            (token, k) =>
              token.v === 'setStateDescription' &&
              v(k + 2) === v(i - 2) &&
              v(k + 4) === name &&
              v(k + 5) === '[',
          ),
        )
        .map(([, list]) => list.map(matching))
        .filter(
          (list) =>
            list.length === max + 1 && list.every((choice) => choice?.file === slider.file && choice.text),
        ),
    );
    const at = between(i + 2, stop, (j) => v(j) === 'onProgressChanged' || v(j) === 'onStopTrackingTouch');
    if (!title || !choices || at < 0) return;
    const control = { ...slider, ...label };
    for (const option of choices)
      if (option) transitions.push({ action: control, via: site(at), kind: 'select', result: option });
  }

  function composeControl(i: number, method: string, stop: number) {
    if (
      !/^(?:Text|BasicText|Button|ElevatedButton|OutlinedButton|TextButton|FilledTonalButton|IconButton|Chip|FilterChip|Icon|Switch|Row|Card|Box|ListItem|Tab|NavigationBarItem)$/.test(
        method,
      ) ||
      v(i + 1) !== '(' ||
      stop <= i + 1
    )
      return i;
    const last = v(stop + 1) === '{' ? end(stop + 1) : stop;
    const clicked = between(
      i + 2,
      stop,
      (j) =>
        ['onClick', 'clickable', 'onCheckedChange', 'onSelected'].includes(v(j)) && ts[j].parent === i + 1,
    );
    const button = clicked >= 0 || method.endsWith('Button');
    const textView = /^(?:BasicText|Text|Icon)$/.test(method);
    if (!button && !textView) return i;
    let textAt = i;
    if (!textView) {
      textAt = between(stop + 1, last, (j) => ['Text', 'BasicText'].includes(v(j)) && v(j + 1) === '(');
      if (textAt < 0)
        textAt = between(i + 2, stop, (j) => ['Text', 'BasicText'].includes(v(j)) && v(j + 1) === '(');
    }
    let val: Label | undefined, initial: Label | undefined, test: string | undefined;
    if (textAt >= 0 && method !== 'Icon') {
      const label = named(textAt + 2, end(textAt + 1), 'text');
      const index = label >= 0 ? label + 2 : textAt + 2;
      if (v(index) === 'if' && v(index + 1) === '(') {
        const close = end(index + 1);
        test = ts
          .slice(index + 2, close)
          .map((t) => t.v)
          .join('');
        val = literal(close + 1);
        const other = between(close + 1, end(textAt + 1), (k) => v(k) === 'else');
        if (other > 0) initial = literal(other + 1);
      } else if (v(index + 1) !== '+') val = literal(index);
    }
    const conditionName = test || condition(i);
    const icon = between(i + 2, last, (j) => !!ref(j, 'drawable'));
    const tag = between(i + 2, stop, (j) => v(j) === 'testTag');
    const id = tag >= 0 && safe(ts[tag + 2]?.literal) ? ts[tag + 2]?.literal : undefined;
    const style = named(i + 2, stop, 'fontSize');
    const size = style >= 0 ? parseFloat(v(style + 2)) : undefined;
    const paint = named(i + 2, stop, 'color');
    const ink =
      paint < 0
        ? undefined
        : v(paint + 2) === 'Color'
          ? tint(v(paint + 4))
          : table.color(file, '@color/' + ref(paint + 4, 'color'));
    let container = stem(file);
    for (let p = ts[i].parent, n = 0; p >= 0 && n++ < 32; p = ts[p].parent) {
      if (v(p) !== '{' || v(p - 1) !== ')') continue;
      const open = between(Math.max(0, p - 40), p, (j) => v(j) === '(' && end(j) === p - 1);
      const route = ts[open + 1]?.literal;
      if (open < 0 || v(open - 1) !== 'composable' || !route || !safe(route)) continue;
      container = route;
      break;
    }
    const kind =
      method === 'Switch'
        ? 'switch'
        : method === 'Tab'
          ? 'tab'
          : button
            ? 'button'
            : method === 'Icon'
              ? 'icon'
              : size && size >= 21
                ? 'title'
                : 'text';
    const evidence =
      !added.has(ts[i].line) && textAt >= 0 && added.has(ts[textAt].line) ? site(textAt) : site(i);
    const prior =
      initial && add({ ...evidence, kind, ...initial, id, color: ink, fontSize: size, container });
    if (!val && !id && icon < 0) return i;
    const item = add({
      ...evidence,
      kind,
      text: '',
      ...val,
      id,
      condition: conditionName,
      color: ink,
      fontSize: size || undefined,
      icon: icon < 0 ? undefined : ref(icon, 'drawable'),
      container,
    });
    if (prior) initialLabels.set(item, prior);
    owners.set(item, scope(i));
    if (container !== stem(file)) {
      const list = routes.get(container) || [];
      list.push(item);
      routes.set(container, list);
    }
    if (clicked >= 0) {
      const start = between(clicked + 1, stop, (j) => v(j) === '{' || v(j) === ',');
      if (start > 0 && v(start) === '{') {
        const stateKey = test?.replace(/^!/, '').replace(/\.value$/, '');
        const enabled = !!state.get(scope(i) + ':' + stateKey);
        const ui = prior && test && test.startsWith('!') === enabled ? prior : item;
        actions.push({ start, stop: end(start), ui });
      }
    }

    return button ? last : i;
  }

  function readWidgets() {
    // A title resource is only attached to a visible item constructor. Keep
    // the enum identity so its matching when branch can be followed later.
    const entries = new Map<string, UI>();
    const pathAt = (i: number) => (v(i + 1) === '.' ? v(i) + '.' + v(i + 2) : undefined);
    for (let i = 0; i < ts.length; i++) {
      const method = v(i),
        stop = end(i + 1);
      if (method === 'setOnSeekBarChangeListener' && v(i - 1) === '.' && stop > i + 1) {
        seekBar(i, stop);
        continue;
      }
      if (
        /(?:Item|Option|MenuEntry|Preference|Row)(?:Model)?$/.test(method) &&
        method !== 'Row' &&
        v(i + 1) === '(' &&
        v(i + 3) === '.' &&
        stop > i + 5
      ) {
        const id = pathAt(i + 2);
        if (!id || !/^(\w+)\.\w+$/.test(id)) continue;
        const position = between(i + 2, stop, (j) => !!ref(j, 'string') && ts[j].parent === i + 1);
        if (position < 0) continue;
        const info = literal(position);
        if (!info) continue;
        const icon = between(i + 2, stop, (j) => !!ref(j, 'drawable'));
        const type = pathAt(i + 6)?.split('.')[1] || '';
        const kind = /[Dd]ivider|[Ss]ection|[Tt]itle/.test(type)
          ? 'label'
          : /[Ss]witch/.test(type)
            ? 'switch'
            : 'row';
        const item = add({
          ...site(position),
          kind,
          ...info,
          id,
          icon: ref(icon, 'drawable'),
          container: stem(file),
          condition: condition(i),
        });
        if (kind !== 'label') entries.set(id, item);
        continue;
      }
      if (
        ((method === 'setText' && v(i + 1) === '(') || (method === 'text' && v(i + 1) === '=')) &&
        v(i - 1) === '.'
      ) {
        const name = v(i - 2),
          info = literal(i + 2);
        if (!info || !name || v(i + 3) === '+') continue;
        const control = controlled.has(name) || buttonNames.has(name);
        const attr = matching(name);
        assignments.set(
          i,
          add({
            ...attr,
            ...site(i),
            ...info,
            kind: control ? 'button' : attr?.kind || 'text',
            id: attr?.id || name,
            condition: condition(i),
            container: attr?.container || stem(file),
          }),
        );
        continue;
      }
      if (method === 'setTitle' || method === 'setMessage') {
        const val = literal(i + 2);
        if (!val || v(i + 1) !== '(') continue;
        const within = between(
          Math.max(0, i - 44),
          i,
          (j) => /Dialog(?:Builder)?$/.test(v(j)) && v(j - 1) !== 'import',
        );
        if (within < 0) continue;
        const item = add({
          ...site(i),
          kind: method === 'setTitle' ? 'title' : 'text',
          ...val,
          container: 'dialog',
        });
        dialogs.set(i, item);
      }

      i = composeControl(i, method, stop);
    }
    for (let i = 0; i < ts.length; i++) {
      const id = pathAt(i);
      if (!id || v(i + 3) !== '->' || !entries.has(id)) continue;
      const start = i + 4;
      const stop =
        v(start) === '{' ? end(start) : between(start, ts.length, (j) => ts[j].line > ts[start].line);
      if (stop > start) actions.push({ start, stop, ui: entries.get(id) });
    }
  }
  function follow(action: (typeof actions)[number]) {
    const { start, stop, name } = action;
    const control =
      action.ui || matching(name) || (name ? local.find((l) => l.id === name && !l.condition) : undefined);
    if (!control) return;
    if (control.kind === 'text') control.kind = 'button';
    const route = dispatch(start, stop);
    if (route >= 0) table.listeners.set(control, site(route));
    if (route >= 0 && v(route) === 'startActivity') {
      const target = between(
        route + 2,
        end(route + 1),
        (j) => (v(j + 1) === '::' || v(j + 1) === '.') && v(j + 2) === 'class',
      );
      const destination = v(target);
      const layouts = table.linked.get(destination);
      const result =
        layouts &&
        unique(xml.filter((m) => m.kind === 'title' && !m.condition && layouts.has(key(stem(m.file))!)));
      if (result)
        transitions.push({ action: control, via: site(route), result, kind: 'navigate', destination });
    }
    if (route >= 0 && v(route) === 'navigate' && end(route + 1) === route + 3) {
      const destination = ts[route + 2]?.literal;
      if (destination) {
        const targets = routes.get(destination)?.filter((t) => t.text && !t.condition) || [];
        const result = unique(targets.filter((t) => t.kind === 'title')) || unique(targets);
        if (result)
          transitions.push({ action: control, via: site(route), result, kind: 'navigate', destination });
      }
    }
    const emit = (result: UI, kind: Transition['kind'], index: number, before?: UI, destination?: string) => {
      if (control === result || !result.text) return;
      transitions.push({ action: control, via: site(index), result, kind, before, destination });
    };
    for (let i = start; i < stop; i++) {
      if (
        ((v(i) === 'Toast' && v(i + 2) === 'makeText') || (v(i) === 'Snackbar' && v(i + 2) === 'make')) &&
        v(i + 1) === '.' &&
        v(i + 3) === '('
      ) {
        const close = end(i + 3);
        const comma = between(i + 4, close, (j) => v(j) === ',' && ts[j].parent === i + 3);
        const val = comma > 0 && literal(comma + 1);
        if (val && v(close + 1) === '.' && v(close + 2) === 'show' && v(close + 3) === '(') {
          emit(add({ ...site(comma + 1), ...val, kind: 'text', container: stem(file) }), 'reveal', i);
          i = close + 2;
          continue;
        }
      }
      if (v(i) === 'show' && v(i - 1) === '.') {
        const destination = v(i - 2),
          layout = table.linked.get(destination);
        if (layout) {
          const matches = xml.filter((l) => layout.has(key(stem(l.file))!) && l.text && !l.condition);
          const result = unique(matches.filter((l) => l.kind === 'title')) || unique(matches);
          if (result) emit(result, 'modal', i, undefined, destination);
        } else {
          const matches = [...dialogs].filter(([j]) => j > start && j < i).map(([, ui]) => ui);
          const result = unique(matches.filter((l) => l.kind === 'title')) || unique(matches);
          if (result) emit(result, 'modal', i);
        }
      }
      if (v(i) === '=' && v(i - 1)) {
        const name = v(i - 1) === 'value' && v(i - 2) === '.' ? v(i - 3) : v(i - 1);
        if (!name || !['true', '!', 'false'].includes(v(i + 1))) continue;
        const flip = v(i + 1) === '!';
        if (flip && v(i + 2) !== name) continue;
        const initial = state.get(scope(i) + ':' + name);
        const after = flip ? !initial : v(i + 1) === 'true';
        if (initial === after) continue;
        for (const item of local) {
          if (!item.condition || owners.get(item) !== scope(i)) continue;
          const cond = item.condition.replace(/^!/, '').replace(/\.value$/, '');
          if (cond !== name) continue;
          const prior = initialLabels.get(item);
          if (item.condition.startsWith('!') !== after) emit(item, flip ? 'toggle' : 'reveal', i, prior);
          else if (prior) emit(prior, flip ? 'toggle' : 'replace', i, item);
        }
      }
      if (v(i - 1) !== '.') continue;
      const receiver = v(i - 2);
      if ((v(i) === 'setText' && v(i + 1) === '(') || (v(i) === 'text' && v(i + 1) === '=')) {
        const id = ids.get(receiver) || receiver;
        const result = assignments.get(i);
        if (!result || v(i - 3) === 'else') continue;
        const prior =
          matching(receiver) ||
          local.find((l) => l !== result && key(l.id) === key(id) && l.line < ts[start].line);
        if (result.text !== prior?.text) emit(result, 'replace', i, prior);
      }
      if (
        (['visibility', 'setVisibility'].includes(v(i)) && [v(i + 2), v(i + 4)].includes('VISIBLE')) ||
        (v(i) === 'isVisible' && v(i + 1) === '=' && v(i + 2) === 'true')
      ) {
        const target = matching(receiver);
        const hidden = xml.filter(
          (l) =>
            key(l.condition) === key(ids.get(receiver) || receiver) &&
            (!layouts.size || layouts.has(key(stem(l.file))!)),
        );
        const result = target?.condition
          ? target
          : unique(hidden.filter((l) => l.kind === 'title')) || unique(hidden);
        if (result) emit(result, 'reveal', i);
      }
    }
  }

  indexBindings();
  indexListeners();
  readWidgets();
  for (const action of actions) follow(action);
}

// Unambiguous Kotlin and Java function bodies. Overloads cannot be resolved
// safely without a compiler and are ignored.
function functions(ts: Token[]) {
  const methods = new Map<string, number>(),
    seen = new Set<string>();
  for (let i = 1; i < ts.length; i++) {
    if (!['fun', 'void'].includes(ts[i - 1].v) || ts[i + 1]?.v !== '(') continue;
    const open = ts[i + 1].end + 1;
    if (ts[open]?.v !== '{') continue;
    const name = ts[i].v;
    if (seen.has(name)) methods.delete(name);
    else methods.set(name, open);
    seen.add(name);
  }
  return methods;
}

// Tests supply evidence for a click and a positive visibility assertion only.
// The UI, its handler and destination copy must also exist in production source.
function espresso(file: string, ts: Token[], table: Table, elements: UI[], transitions: Transition[]) {
  const methods = functions(ts);
  const v = (i: number) => ts[i]?.v;
  const end = (i: number) => ts[i]?.end ?? i;
  function positive(start: number, stop: number) {
    for (let i = start; i < stop; i++) {
      if (v(i) !== 'withText' || v(i + 1) !== '(' || end(i + 1) !== i + 3) continue;
      const text = ts[i + 2].literal;
      if (!text) continue;
      const check = ts
        .slice(i + 4, Math.min(stop, i + 16))
        .map((t) => t.v)
        .join('');
      if (!/^\)\.(?:check\(matches\(isDisplayed\(\)\)\)|any\{isDisplayed\(\)\.matches\()/.test(check))
        continue;
      if (
        (v(i - 1) === '(' && v(i - 2) === 'onView') ||
        (v(i - 1) === ',' && v(ts[i].parent - 1) === 'findAll')
      )
        return { text, line: ts[i].line };
    }
  }
  for (const block of methods.values()) {
    const stop = end(block);
    for (let i = block + 1; i < stop; i++) {
      if (v(i) !== 'onView' || v(i + 1) !== '(' || v(i + 2) !== 'withId' || v(i + 3) !== '(') continue;
      if (
        v(i + 4) !== 'R' ||
        v(i + 5) !== '.' ||
        v(i + 6) !== 'id' ||
        v(i + 7) !== '.' ||
        end(i + 1) !== i + 10
      )
        continue;
      const id = v(i + 8),
        perform = i + 12;
      if (!id || v(perform) !== 'perform' || v(perform + 1) !== '(') continue;
      const close = end(perform + 1);
      if (v(close - 3) !== 'click' || v(close - 2) !== '(' || v(close - 1) !== ')') continue;
      const control = unique(
        [...table.listeners.keys()].filter((m) => m.id === id || (m.container === id && m.text)),
      );
      if (!control) continue;
      const next = v(close + 1) === ';' ? close + 2 : close + 1;
      const helper = methods.get(v(next));
      const expected =
        v(next) === 'onView'
          ? positive(next, Math.min(next + 18, stop))
          : helper !== undefined && /^assert|^verify/.test(v(next)) && v(next + 1) === '('
            ? positive(helper + 1, end(helper))
            : undefined;
      if (
        !expected ||
        elements.some((e) => e.file === control.file && e.text === expected.text && !e.condition)
      )
        continue;
      const source = unique(table.displayed.get(expected.text) || []);
      if (!source) continue;
      const action = control.id === id ? control : { ...control, id };
      const assertion = { file, line: expected.line };
      const result = unique(elements.filter((e) => e.text === expected.text)) || {
        ...source,
        resource: source,
        text: expected.text,
        kind: 'text' as const,
      };
      if (!elements.includes(result)) elements.push(result);
      transitions.push({ action, result, via: table.listeners.get(control)!, assertion, kind: 'navigate' });
    }
  }
}

const isTest = /(?:^|\/)(?:androidTest\w*|tests?|testFixtures|__tests__)\/|(?:Tests?|Spec)\.(?:kt|java)$/i;
export function extractAndroid(files: NativeFile[]): Extraction {
  const table = resources(files);
  const xml = [...table.layouts.entries()].flatMap(([file, nodes]) => xmlElements(file, nodes, table));
  const elements = [...xml],
    transitions: Transition[] = [];
  const code = files
    .filter((f) => /\.(?:java|kt)$/.test(f.file))
    .map((f) => ({ file: f.file, ts: tokenize(f.text), added: new Set(f.added) }));
  for (const { file, ts } of code) {
    if (isTest.test(file)) continue;
    const refs = new Set<string>();
    for (let i = 0; i < ts.length; i++) {
      if (
        ts[i].v === 'R' &&
        ts[i + 1]?.v === '.' &&
        ts[i + 2]?.v === 'layout' &&
        ts[i + 3]?.v === '.' &&
        ts[i + 4]
      )
        refs.add(key(ts[i + 4].v)!);
      if (ts[i].v.endsWith('Binding')) refs.add(key(ts[i].v.slice(0, -7))!);
    }
    for (const [layout, nodes] of table.layouts)
      if (refs.has(key(stem(layout))!)) {
        for (const node of nodes)
          if (node.name === 'include' && node.attrs.layout?.startsWith('@layout/'))
            refs.add(key(node.attrs.layout.slice(8))!);
      }
    if (refs.size) table.linked.set(stem(file), refs);
  }
  for (const { file, ts, added } of code)
    if (!isTest.test(file)) sourceUI(file, ts, added, table, xml, elements, transitions);
  for (const { file, ts } of code) if (isTest.test(file)) espresso(file, ts, table, elements, transitions);
  return { elements, transitions, colors: [...new Set(table.colors)] };
}
