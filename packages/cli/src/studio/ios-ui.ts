import { sensitive } from '../mobile/plan.ts';
import type { Extraction, NativeFile, Site, UI } from './evidence.ts';

// Static evidence only. Keep literals separate from the token stream so a comment,
// translation or string containing source text can never declare another view.
type Token = { s: string; text?: string; line: number; end?: number; parent?: number };
export function lex(code: string) {
  const t: Token[] = [];
  const stack: number[] = [];
  const opens: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const re = /\/[/*]|#{0,12}"{3}|#{0,12}"|'|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|==|!=|\S/g;
  let line = 1,
    last = 0;
  function advance(end: number) {
    for (let i = last; i < end; i++) if (code[i] === '\n') line++;
    last = end;
  }
  for (let m; (m = re.exec(code)); ) {
    const s = m[0];
    if (s === '//') {
      const next = code.indexOf('\n', re.lastIndex);
      if (next < 0) break;
      re.lastIndex = next;
      continue;
    }
    if (s === '/*') {
      const block = /\/\*|\*\//g;
      block.lastIndex = re.lastIndex;
      let d = 1;
      while (d) {
        const part = block.exec(code);
        if (!part) return t;
        d += part[0] === '/*' ? 1 : -1;
      }
      re.lastIndex = block.lastIndex;
      continue;
    }
    advance(m.index);
    const parent = stack.at(-1);
    if (s.includes('"') || s === "'") {
      const close = [...s].reverse().join('');
      const begin = re.lastIndex;
      let end = begin;
      while (end < code.length && !code.startsWith(close, end)) end += code[end] === '\\' ? 2 : 1;
      if (end >= code.length) break;
      let text: string | undefined;
      if (s === '"' && end - begin < 512) {
        try {
          text = JSON.parse(code.slice(begin - 1, end + 1));
        } catch {
          /* dynamic interpolation or non-JSON escape */
        }
      }
      t.push({ s: '""', text, line, parent });
      re.lastIndex = end + close.length;
      continue;
    }
    if (parent !== undefined && opens[t[parent].s] === s) {
      t[parent].end = t.length;
      stack.pop();
    }
    if (Object.hasOwn(opens, s)) {
      if (stack.length >= 128) return [];
      stack.push(t.length);
    }
    t.push({ s, line, parent });
  }
  return t;
}

type Copy = Site & { text: string };
type Localization = Map<string, Copy | null>;
type Wiring = {
  views: Map<string, UI>;
  blankLabels: Set<string>;
  handlers: { id: string; fn: string; via: Site }[];
  updates: { fn: string; id: string; result: UI }[];
  routes: { action: UI; via: Site; destination: string }[];
  aliases: Map<string, string>;
};
type State = { key: string; value: boolean; group: number; modal?: boolean };
type Control = { action: UI; via: Site; key: string; value?: boolean | string; durationMs?: number };
type Output = { item: UI; key: string; value?: boolean; group?: number; modal?: boolean };
const word = /^[A-Za-z_]\w*$/;
function visible(v?: string): v is string {
  if (!v?.trim() || v.length > 160) return false;
  const value = v.normalize('NFKC');
  return (
    !sensitive.test(value) &&
    !/[<>{}\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|(?:https?|file|data|javascript):|%\d*\$?[@df]|[a-z\d_-]{40,}/iu.test(
      value,
    )
  );
}
const styleSizes = new Map([
  ['largeTitle', 34],
  ['title', 28],
  ['title2', 22],
  ['title3', 20],
  ['headline', 17],
  ['subheadline', 15],
  ['body', 17],
  ['caption', 12],
]);
const swiftKinds = new Map<string, UI['kind']>([
  ['Button', 'button'],
  ['NavigationLink', 'button'],
  ['Toggle', 'switch'],
  ['Text', 'text'],
  ['Label', 'label'],
  ['Image', 'icon'],
  ['alert', 'title'],
  ['TextField', 'input'],
  ['SecureField', 'input'],
  ['navigationTitle', 'title'],
  ['navigationBarTitle', 'title'],
]);

// Keep the joins linear and decline implausibly broad one-to-many bindings.
// A generated file can repeat one identifier thousands of times.
function indexBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

function scan(file: NativeFile, translations: Localization, data: Extraction, wire: Wiring) {
  const t = lex(file.text);
  const site = (i: number): Site => ({ file: file.file, line: t[i].line });
  const s = (i: number) => t[i]?.s ?? '';
  const end = (i: number) => t[i]?.end ?? i;
  const where = (lo: number, hi: number, v: string) => {
    for (let i = lo; i < hi; i++) if (s(i) === v) return i;
    return -1;
  };
  const owners = new Map<number, string>();
  const containers: string[] = [];
  const methods = new Map<number, string>();
  const localActions = new Map<string, number>();
  let objcClass = '';
  const initial = new Map<string, boolean>();
  const disabledBy = new WeakMap<UI, string>();
  const literals = new Map<string, Copy>();
  const colors = new Map<string, string>();
  const arrays = new Map<string, number>();
  const writes: Control[] = [],
    readings: Output[] = [];
  const scope = (i: number, key: string) => containers[i] + '.' + key.replace(/^\$/, '');
  function copy(i: number): Copy | undefined {
    if (s(i) === 'NSLocalizedString' && s(i + 1) === '(') i += 2;
    else if (s(i) === 'String' && s(i + 2) === 'localized' && s(i + 3) === ':') i += 4;
    if (s(i) === '@') i++;
    const text = t[i]?.text;
    if (text === undefined) return literals.get(scope(i, s(i)));
    if (!visible(text)) return;
    if (translations.has(text)) return translations.get(text) ?? undefined;
    return { ...site(i), text };
  }
  function paint(i: number): string | undefined {
    if (!/^(?:UI)?Color$/.test(s(i))) return colors.get(scope(i, s(i)));
    const stop = end(i + 1);
    const rgb = ['red', 'green', 'blue'].map((channel) => {
      const at = where(i + 2, stop, channel);
      return at >= 0 && s(at + 1) === ':' ? Number(s(at + 2)) : NaN;
    });
    if (rgb.every((x) => x >= 0 && x <= 1))
      return (
        '#' +
        rgb
          .map((x) =>
            Math.round(x * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      );
    const hex = t[i + 4]?.text;
    if (s(i + 2) === 'hex' && hex && /^#[a-f0-9]{6}$/i.test(hex)) return hex;
  }
  // Scopes prevent identical state names in sibling views from being linked.
  for (let i = 0; i < t.length; i++) {
    if (['struct', 'class', 'extension'].includes(s(i)) && word.test(s(i + 1))) {
      const at = where(i + 2, Math.min(i + 64, t.length), '{');
      if (at >= 0) owners.set(at, s(i + 1));
    }
    const parent = t[i].parent;
    if (s(i) === '@' && s(i + 1) === 'implementation') objcClass = s(i + 2);
    if (s(i) === '@' && s(i + 1) === 'end') objcClass = '';
    containers[i] = owners.get(i) ?? (parent !== undefined ? containers[parent] : objcClass || file.file);
    if (s(i) === 'func' || (s(i) === '-' && s(i + 1) === '(' && ['IBAction', 'void'].includes(s(i + 2)))) {
      const fn = s(i) === 'func' ? s(i + 1) : s(i + 4),
        at = where(i + 1, Math.min(i + 80, t.length), '{');
      if (at >= 0 && word.test(fn)) {
        const name = scope(i, fn);
        methods.set(at, name);
        if (s(i) === 'func' && s(i + 2) === '(' && s(i + 3) === ')')
          localActions.set(name, localActions.has(name) ? -1 : at);
      }
    }
    if (s(i) === 'Color' || s(i) === 'UIColor') {
      const ink = paint(i);
      if (ink) {
        data.colors!.push(ink);
        if (s(i - 1) === '=') colors.set(scope(i, s(i - 2)), ink);
      }
    }
    if ((s(i) === 'let' || s(i) === 'var') && word.test(s(i + 1))) {
      if (sensitive.test(s(i + 1)) || (parent !== undefined && !owners.has(parent))) continue;
      const k = scope(i, s(i + 1)),
        eq = s(i + 2) === ':' ? end(i + 3) + 1 : i + 2;
      if (s(eq) !== '=') continue;
      if (['true', 'false'].includes(s(eq + 1))) initial.set(k, s(eq + 1) === 'true');
      if (s(eq + 1) === '[') arrays.set(k, eq + 1);
      if (s(eq + 1) === 'UILabel' && s(eq + 2) === '(' && s(eq + 3) === ')') wire.blankLabels.add(k);
      if (visible(t[eq + 1]?.text)) literals.set(k, { text: t[eq + 1].text!, ...site(eq + 1) });
    }
  }
  function presentation(open: number): State | undefined {
    const key = where(open + 1, end(open), 'isPresented');
    if (key >= 0 && s(key + 1) === ':' && s(key + 2).startsWith('$'))
      return { key: s(key + 2).slice(1), value: true, group: open, modal: true };
  }
  function guard(i: number): State | undefined {
    for (let at = t[i].parent; at !== undefined; at = t[at].parent) {
      if (s(at) !== '{') continue;
      let open = at,
        flip = false;
      if (s(open - 1) === 'else' && s(open - 2) === '}') {
        open = t[open - 2].parent ?? open;
        flip = true;
      }
      if (['sheet', 'fullScreenCover', 'popover', 'alert'].includes(s((t[open - 1]?.parent ?? 0) - 1))) {
        const anchor = t[open - 1].parent!;
        const visible = presentation(anchor);
        if (visible) return visible;
      }
      const negate = s(open - 2) === '!';
      if (word.test(s(open - 1)) && s(open - (negate ? 3 : 2)) === 'if')
        return { key: s(open - 1), value: negate === flip, group: open };
      // Do not interpret a compound or runtime predicate as an unconditional mutation.
      for (let j = open - 1; j >= 0 && j > open - 48; j--) {
        if ([';', '{', '}'].includes(s(j))) break;
        if (['if', 'switch', 'guard'].includes(s(j))) return { key: '?', value: true, group: open };
      }
    }
  }
  function report(action: UI, lo: number, hi: number) {
    const fn = s(lo) === 'self' && s(lo + 1) === '.' ? lo + 2 : lo;
    if (fn + 3 === hi && s(fn + 1) === '(' && s(fn + 2) === ')') {
      const body = localActions.get(scope(fn, s(fn)));
      if (body !== undefined && body >= 0) {
        lo = body + 1;
        hi = end(body);
      }
    }
    const duration = where(lo, hi, 'duration');
    const seconds = duration >= 0 && s(duration + 1) === ':' ? Number(s(duration + 2)) : 0;
    const durationMs = seconds >= 0.1 && seconds <= 1.6 ? Math.round(seconds * 1000) : undefined;
    for (let j = lo; j < hi; j++) {
      if (!word.test(s(j)) || !['=', '.'].includes(s(j + 1)) || sensitive.test(s(j))) continue;
      if (['let', 'var'].includes(s(j - 1)) || (s(j - 1) === '.' && s(j - 2) !== 'self') || guard(j))
        continue;
      const key = scope(j, s(j));
      const control = { action, via: site(j), key, durationMs };
      if (s(j + 1) === '.' && s(j + 2) === 'toggle' && s(j + 3) === '(') writes.push(control);
      if (s(j + 1) === '=') {
        if (['true', 'false'].includes(s(j + 2))) writes.push({ ...control, value: s(j + 2) === 'true' });
        else if (s(j + 2) === '!' && s(j + 3) === s(j)) writes.push(control);
        else if (t[j + 2]?.text && visible(t[j + 2].text)) writes.push({ ...control, value: t[j + 2].text });
      }
    }
  }
  function modifiers(item: UI, index: number) {
    let at = index,
      gesture = -1,
      enabled = true;
    for (let m = 0; m < 20 && s(at) === '.'; m++) {
      const fn = s(at + 1),
        lo = at + 2,
        hi = end(lo);
      if (hi <= lo) break;
      if (fn === 'hidden' || (fn === 'opacity' && Number(s(lo + 1)) === 0 && hi === lo + 2)) return 'hidden';
      if (fn === 'disabled' && s(lo + 1) !== 'false' && initial.get(scope(index, s(lo + 1))) !== false)
        enabled = false;
      if (fn === 'disabled' && hi === lo + 2 && initial.get(scope(index, s(lo + 1))) === false)
        disabledBy.set(item, scope(index, s(lo + 1)));
      if (fn === 'allowsHitTesting' && s(lo + 1) === 'false') enabled = false;
      if (fn === 'accessibilityIdentifier' && visible(t[lo + 1]?.text)) item.id = t[lo + 1].text;
      if (fn === 'font') {
        const name = s(lo + 2);
        item.fontSize = styleSizes.get(name);
        if (['largeTitle', 'title', 'title2'].includes(name) && item.kind === 'text') item.kind = 'title';
        if (name === 'headline' || where(lo + 1, hi, 'bold') >= 0) item.bold = true;
        if (name === 'system' && s(lo + 4) === 'size' && Number(s(lo + 6))) item.fontSize = Number(s(lo + 6));
      }
      if (fn === 'bold' || (fn === 'fontWeight' && ['bold', 'semibold', 'heavy'].includes(s(lo + 2))))
        item.bold = true;
      if (['foregroundStyle', 'foregroundColor', 'tint', 'background'].includes(fn)) {
        const ink = paint(lo + 1);
        if (ink)
          item[fn === 'background' || (fn === 'tint' && item.kind === 'button') ? 'background' : 'color'] =
            ink;
      }
      if (fn === 'onTapGesture' && s(lo) === '{') {
        item.kind = 'button';
        gesture = lo;
      }
      at = hi + 1;
    }
    if (enabled && gesture >= 0) report(item, gesture + 1, end(gesture));
    return enabled ? 'active' : 'disabled';
  }
  // Only materialize fields that are actually read by the row's view builder.
  // A fixture object may also contain private metadata. Never emit a whole row.
  function list(i: number) {
    const collection = s(i + 2),
      array = arrays.get(scope(i, collection));
    const open = end(i + 1) + 1,
      close = end(open);
    if (array === undefined || s(open) !== '{' || !word.test(s(open + 1)) || s(open + 2) !== 'in') return;
    let binding = s(open + 1),
      body = open + 3;
    if (s(i + 3) === '.' && s(i + 4) === 'indices') {
      if (
        s(body) !== 'let' ||
        s(body + 2) !== '=' ||
        s(body + 3) !== collection ||
        s(body + 4) !== '[' ||
        s(body + 5) !== binding ||
        s(body + 6) !== ']'
      )
        return;
      binding = s(body + 1);
      body += 7;
    } else if (![',', ')'].includes(s(i + 3))) return;
    const columns: { key: string; at: number; image: boolean }[] = [];
    for (let j = body; j < close && columns.length < 4; j++) {
      const image = s(j) === 'Image' && s(j + 2) === 'systemName' && s(j + 3) === ':';
      if (s(j + 1) !== '(' || (!image && s(j) !== 'Text')) continue;
      const arg = j + (image ? 4 : 2);
      if (s(arg) !== binding) continue;
      const key = s(arg + 1) === '.' ? s(arg + 2) : '0';
      if (sensitive.test(key) || end(j + 1) !== arg + (s(arg + 1) === '.' ? 3 : 1)) continue;
      columns.push({ at: j, key, image });
    }
    if (!columns.length) return;
    let row = array + 1;
    for (let n = 0; n < 24 && row < end(array); n++) {
      const fields = new Map<string, Copy>();
      // [String], [(String, …)], and [Model(name: "…", …)].
      if (word.test(s(row)) && s(row + 1) === '(') row++;
      const tuple = s(row) === '(',
        stop = tuple ? end(row) : row + 1;
      let arg = tuple ? row + 1 : row;
      for (let col = 0; col < 32 && arg < stop; col++) {
        const named = s(arg + 1) === ':';
        const key = named ? s(arg) : String(col);
        if (named) arg += 2;
        if (t[arg]?.text && visible(t[arg].text) && [',', ')', ']'].includes(s(arg + 1))) {
          fields.set(key, { ...site(arg), text: t[arg].text! });
        }
        while (arg < stop && s(arg) !== ',') arg = end(arg) + 1;
        arg++;
      }
      const icon = columns.find((c) => c.image);
      let first = true;
      for (const col of columns) {
        const value = fields.get(col.key);
        if (col.image || !value) continue;
        const item: UI = {
          ...site(col.at),
          kind: first ? 'row' : 'text',
          container: containers[i],
          text: value.text,
          resource: { file: value.file, line: value.line },
        };
        if (first && icon) item.icon = fields.get(icon.key)?.text;
        if (modifiers(item, end(col.at + 1) + 1) === 'hidden') continue;
        data.elements.push(item);
        first = false;
      }
      row = tuple ? stop + 1 : stop;
      if (s(row) !== ',') break;
      row++;
    }
  }
  for (let i = 0; i < t.length; i++) {
    if (['ForEach', 'List'].includes(s(i)) && s(i + 1) === '(') list(i);
    const kind = swiftKinds.get(s(i)),
      start = i + 1;
    if (!kind || !['(', '{'].includes(s(start)) || end(start) === start) continue;
    if (s(i) === 'alert' && (s(i - 1) !== '.' || !presentation(start))) continue;
    let last = end(start);
    const button = kind === 'button' || kind === 'switch';
    let arg = s(start) === '{' ? -1 : start + 1;
    if (['verbatim', 'title', 'text'].includes(s(arg)) && s(arg + 1) === ':') arg += 2;
    let actionAt = -1,
      labelAt = -1;
    const destination = s(i) === 'NavigationLink' ? where(start + 1, last, 'destination') : -1;
    if (button) {
      if (s(start) === '{') actionAt = start;
      else {
        const tag = where(start + 1, last, 'action');
        if (tag >= 0 && s(tag + 1) === ':') {
          actionAt = s(tag + 2) === '{' ? tag + 2 : (localActions.get(scope(i, s(tag + 2))) ?? -1);
        }
      }
      if (s(last + 1) === '{') {
        if (actionAt >= 0 || kind === 'switch' || destination >= 0) labelAt = last + 1;
        else actionAt = last + 1;
        last = end(last + 1);
      }
      if (s(last + 1) === 'label' && s(last + 2) === ':' && s(last + 3) === '{') {
        labelAt = last + 3;
        last = end(labelAt);
      }
      if (labelAt >= 0)
        for (let k = labelAt + 1; k < last; k++) {
          if (['Label', 'Text'].includes(s(k)) && s(k + 1) === '(') {
            arg = k + 2;
            break;
          }
        }
    }
    const icon =
      where(start + 1, last, 'systemImage') >= 0
        ? where(start + 1, last, 'systemImage')
        : where(start + 1, last, 'systemName');
    const iconName =
      icon >= 0 && s(icon + 1) === ':' ? t[icon + 2]?.text : kind === 'icon' ? t[arg]?.text : undefined;
    const emit = (value: Copy | undefined, condition?: State, binding?: string) => {
      if (kind === 'icon') value = undefined;
      if (!value && !visible(iconName) && !binding) return;
      const item: UI = { ...site(i), container: containers[i], kind, text: value?.text ?? '' };
      if (value && (value.line !== item.line || value.file !== item.file))
        item.resource = { file: value.file, line: value.line };
      if (visible(iconName)) item.icon = iconName;
      const availability = modifiers(item, last + 1);
      if (availability === 'hidden') return;
      if (condition) {
        item.condition = (condition.value ? '' : '!') + condition.key;
        if (condition.key !== '?' && !(condition.modal && button))
          readings.push({
            item,
            key: scope(i, condition.key),
            value: condition.value,
            group: condition.group,
            modal: condition.modal,
          });
      } else if (binding) readings.push({ item, key: scope(i, binding) });
      if (item.text || item.icon) data.elements.push(item);
      if (
        button &&
        availability === 'active' &&
        (!condition || condition.value === initial.get(scope(i, condition.key)))
      ) {
        if (kind === 'switch') {
          const at = where(start + 1, end(start), 'isOn');
          if (at >= 0 && s(at + 1) === ':' && s(at + 2).startsWith('$'))
            writes.push({ action: item, via: site(at), key: scope(i, s(at + 2)) });
        } else if (s(i) === 'NavigationLink') {
          const dest = destination >= 0 ? destination + 2 : actionAt + 1;
          if (dest > 0 && word.test(s(dest)) && s(dest + 1) === '(')
            wire.routes.push({ action: item, via: site(dest), destination: s(dest) });
        } else if (actionAt >= 0) report(item, actionAt + 1, end(actionAt));
      }
    };
    if (word.test(s(arg)) && s(arg + 1) === '?' && s(arg + 3) === ':') {
      emit(copy(arg + 2), { key: s(arg), value: true, group: i });
      emit(copy(arg + 4), { key: s(arg), value: false, group: i });
    } else {
      const binding = kind === 'text' && word.test(s(arg)) && arg + 1 === end(start) ? s(arg) : undefined;
      emit(copy(arg), s(i) === 'alert' ? presentation(start) : guard(i), binding);
    }
    i = last;
  }
  // For UIKit, connect explicit target/selector pairs to mutations on the
  // same control within the same controller. An arbitrary method is not a tap.
  for (let i = 1; i < t.length; i++) {
    const name = s(i);
    if (!['setTitle', 'setText', 'text', 'title', 'placeholder', 'addTarget', 'addAction'].includes(name))
      continue;
    const swift = s(i - 1) === '.';
    if (!swift && s(i + 1) !== ':') continue;
    const receiver = swift ? s(i - 2) : s(i - 1);
    if (!word.test(receiver) || guard(i)) continue;
    const id = scope(i, receiver);
    const stop = swift ? end(i + 1) : end(t[i].parent ?? i);
    if (name === 'addTarget') {
      if (s(i + 2) !== 'self') continue;
      const sel = where(i + 2, stop, 'selector');
      if (sel < 0 || s(sel + 1) !== '(') continue;
      const selector = sel + (s(sel + 3) === '.' ? 4 : 2);
      if (word.test(s(selector))) wire.handlers.push({ id, fn: scope(i, s(selector)), via: site(sel) });
      continue;
    }
    if (name === 'addAction') {
      const at = where(i + 2, end(i + 1), '{');
      if (at >= 0) {
        const fn = scope(i, '@' + at);
        methods.set(at, fn);
        wire.handlers.push({ id, fn, via: site(i) });
      }
      continue;
    }
    if (swift && s(i + 1) !== (name.startsWith('set') ? '(' : '=')) continue;
    if (name === 'title' && !['self', 'navigationItem'].includes(receiver)) continue;
    if (name === 'setTitle') {
      const state = where(i + 2, stop, swift ? 'for' : 'forState');
      if (state >= 0 && (swift ? s(state + 3) !== 'normal' : s(state + 2) !== 'UIControlStateNormal'))
        continue;
    }
    const val = copy(i + 2);
    if (!val) continue;
    const kind =
      name === 'setTitle' ? 'button' : name === 'placeholder' ? 'input' : name === 'title' ? 'title' : 'text';
    const item: UI = { ...site(i), id: receiver, container: containers[i], kind, text: val.text };
    if (val.file !== item.file || val.line !== item.line) item.resource = { file: val.file, line: val.line };
    let fn: string | undefined;
    for (let j = t[i].parent; j !== undefined; j = t[j].parent) {
      fn = methods.get(j);
      if (fn) break;
    }
    if (fn && !/\.(viewDidLoad|loadView|viewWillAppear|awakeFromNib|init)$/.test(fn)) {
      wire.updates.push({ fn, id, result: item });
    } else {
      wire.views.set(id, item);
      data.elements.push(item);
    }
  }
  const outputsByKey = indexBy(readings, (r) => r.key);
  for (const w of writes) {
    const isOn = initial.get(w.key);
    if (w.action.kind === 'switch') w.action.selected = isOn;
    const outputs = outputsByKey.get(w.key);
    if (!outputs || outputs.length > 32) continue;
    if (typeof w.value === 'string') {
      for (const out of outputs)
        if (out.value === undefined && out.item.text !== w.value) {
          const result: UI = { ...w.via, kind: 'text', container: w.action.container, text: w.value };
          data.elements.push(result);
          data.transitions.push({
            action: w.action,
            result,
            before: out.item.text ? out.item : undefined,
            via: w.via,
            kind: 'replace',
            durationMs: w.durationMs,
          });
        }
    } else {
      if (isOn === undefined && w.value === undefined) continue;
      const target = w.value ?? !isOn;
      if (target === isOn) continue;
      if (target && disabledBy.get(w.action) === w.key) w.action.disabledAfter = true;
      for (const r of outputs)
        if (r.value === target && r.item.text && r.item !== w.action) {
          const before =
            isOn !== undefined
              ? outputs.find((x) => x.group === r.group && x.value === isOn)?.item
              : undefined;
          data.transitions.push({
            action: w.action,
            result: r.item,
            before,
            via: w.via,
            kind: r.modal ? 'modal' : before ? 'toggle' : 'reveal',
            durationMs: w.durationMs,
          });
        }
    }
  }
}

// Interface Builder supplies the initial text and often the sole connection
// to an IBAction. Only read literal attributes, never resolve XML entities.
function interfaceBuilder(file: NativeFile, data: Extraction, wire: Wiring) {
  const xml = file.text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, (x) => x.replace(/[^\n]/g, ' '));
  const stack: { name: string; controller: string; button?: string; hidden: boolean }[] = [];
  const entity = new Map([
    ['&amp;', '&'],
    ['&quot;', '"'],
    ['&apos;', "'"],
    ['&lt;', '<'],
    ['&gt;', '>'],
  ]);
  const xmlId = (key: string) => file.file + '#' + key;
  const controllers = new Map<string, string>();
  const bindings: { id: string; fn: string; target: string; via: Site }[] = [];
  const routes: { id: string; target: string; via: Site }[] = [];
  let cursor = 0,
    line = 1;
  for (const m of xml.matchAll(/<(\/?)(\w+)\b([^<>]{0,4096})>/g)) {
    for (; cursor < m.index; cursor++) if (xml[cursor] === '\n') line++;
    if (m[1]) {
      if (stack.at(-1)?.name === m[2]) stack.pop();
      continue;
    }
    const name = m[2],
      attrs = new Map<string, string>();
    for (const attr of m[3].matchAll(/(\w+)\s*=\s*"([^"]*)"/g))
      attrs.set(
        attr[1],
        attr[2].replace(/&\w+;/g, (c) => entity.get(c) ?? c),
      );
    const id = attrs.get('id'),
      parent = stack.at(-1),
      via = { file: file.file, line };
    const owner = /viewController$/i.test(name) || attrs.get('placeholderIdentifier') === 'IBFilesOwner';
    const controller = owner
      ? (attrs.get('customClass') ?? id ?? file.file)
      : (parent?.controller ?? file.file);
    if (owner && id) controllers.set(id, controller);
    const button = name === 'button' ? id : parent?.button;
    const hidden = !!parent?.hidden || attrs.get('hidden') === 'YES' || attrs.get('alpha') === '0';
    if (!m[3].endsWith('/')) stack.push({ name, controller, button, hidden });
    if (hidden) continue;
    const target = attrs.get('destination'),
      outlet = attrs.get('property');
    if (name === 'outlet' && outlet && target) wire.aliases.set(controller + '.' + outlet, xmlId(target));
    if (name === 'action' && button && target && attrs.has('selector'))
      bindings.push({ id: xmlId(button), fn: attrs.get('selector')!.split(':')[0], target, via });
    if (name === 'segue' && button && target) routes.push({ id: xmlId(button), target, via });
    const kind =
      button && ['button', 'buttonConfiguration', 'state'].includes(name)
        ? 'button'
        : name === 'navigationItem'
          ? 'title'
          : name === 'textField'
            ? 'input'
            : name === 'label' || name === 'textView'
              ? 'text'
              : undefined;
    if (!kind || (name === 'state' && attrs.get('key') !== 'normal')) continue;
    const text = attrs.get(kind === 'text' ? 'text' : kind === 'input' ? 'placeholder' : 'title');
    if (name === 'label' && id && !text) wire.blankLabels.add(xmlId(id));
    if (!text || !visible(text)) continue;
    const item: UI = { ...via, kind, id: button ?? id, container: controller, text };
    if (item.id) wire.views.set(xmlId(item.id), item);
    data.elements.push(item);
  }
  for (const link of bindings) {
    const controller = controllers.get(link.target);
    if (controller) wire.handlers.push({ id: link.id, fn: controller + '.' + link.fn, via: link.via });
  }
  for (const link of routes) {
    const action = wire.views.get(link.id),
      destination = controllers.get(link.target);
    if (action && destination) wire.routes.push({ action, destination, via: link.via });
  }
}

// Read only the source language. Preserve the position of the value, including
// when a translation appears on a different line than its localization key.
function localize(files: NativeFile[]) {
  const table: Localization = new Map();
  for (const file of files) {
    if (!/\.(?:xc)?strings$/i.test(file.file)) continue;
    const t = lex(file.text);
    const set = (key: string | undefined, at: number) => {
      if (!key || !t[at] || table.has(key)) return;
      const { text, line } = t[at];
      table.set(key, visible(text) ? { file: file.file, line, text } : null);
    };
    if (file.file.endsWith('.strings')) {
      for (let i = 0; i < t.length; i++) if (t[i + 1]?.s === '=') set(t[i].text, i + 2);
      continue;
    }
    function entries(at: number) {
      const values = new Map<string, number>();
      if (t[at]?.s !== '{') return values;
      for (let i = at + 1; i < (t[at].end ?? at); ) {
        const key = t[i]?.text;
        if (key === undefined || t[i + 1]?.s !== ':') break;
        values.set(key, i + 2);
        i = (t[i + 2]?.end ?? i + 2) + 2;
      }
      return values;
    }
    const root = entries(0);
    const lang = t[root.get('sourceLanguage') ?? -1]?.text;
    if (!lang) continue;
    for (const [key, at] of entries(root.get('strings') ?? -1)) {
      let value = at;
      for (const k of ['localizations', lang, 'stringUnit', 'value']) value = entries(value).get(k) ?? -1;
      if (value >= 0) set(key, value);
    }
  }
  return table;
}

export function extractIOS(files: NativeFile[]): Extraction {
  const data: Extraction = { elements: [], transitions: [], colors: [] };
  const wire: Wiring = {
    views: new Map(),
    blankLabels: new Set(),
    handlers: [],
    updates: [],
    routes: [],
    aliases: new Map(),
  };
  const translations = localize(files);
  for (const f of files) if (/\.(swift|m|mm)$/i.test(f.file)) scan(f, translations, data, wire);
  for (const f of files) if (/\.(storyboard|xib)$/i.test(f.file)) interfaceBuilder(f, data, wire);
  const updates = indexBy(wire.updates, (v) => v.fn);
  for (const { id, fn, via } of wire.handlers) {
    const action = wire.views.get(wire.aliases.get(id) ?? id);
    if (action?.kind !== 'button') continue;
    const edits = updates.get(fn);
    if (!edits || edits.length > 32) continue;
    for (const update of edits) {
      const label = wire.aliases.get(update.id) ?? update.id;
      const before = wire.views.get(label);
      if ((!before && !wire.blankLabels.has(label)) || before?.text === update.result.text) continue;
      data.elements.push(update.result);
      data.transitions.push({
        action,
        before,
        result: update.result,
        via,
        kind: before ? 'replace' : 'reveal',
      });
    }
  }
  const screens = indexBy(
    data.elements.filter((e) => e.kind === 'title' && !e.condition),
    (e) => e.container ?? '',
  );
  for (const route of wire.routes) {
    const titles = screens.get(route.destination);
    if (titles?.length === 1) data.transitions.push({ ...route, result: titles[0], kind: 'navigate' });
  }
  data.colors = [...new Set(data.colors)];
  return data;
}
