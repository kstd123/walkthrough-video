import type { NativeFile, Transition, UI } from './evidence.ts';
import { plain } from './validate.ts';

// Only resolve a tab bar when the assertion, lookup chain, layout order and
// localized text agree. Never use the default label of a repeated include.
export function navigation(t: Transition, files: NativeFile[]) {
  if (!t.assertion || !t.result.resource) return;
  const proof = files.find((f) => f.file === t.assertion!.file)?.text.split(/\r?\n/);
  const strings = files.find((f) => f.file === t.result.resource!.file);
  if (!proof || !strings) return;
  const lines = proof.slice(Math.max(0, t.assertion.line - 6), t.assertion.line).join('\n');
  const entries = [...lines.matchAll(/\b(\w+)\s*=\s*\w+\.findViewById(?:<[\w.]+>)?\(R\.id\.(\w+)\)/g)];
  const hit = entries.filter(
    (m) => lines.includes(m[1] + '?.isSelected == true') || lines.includes(m[1] + '.isSelected == true'),
  );
  if (hit.length !== 1) return;
  const id = hit[0][2];
  const dictionary = new Map<string, UI>();
  for (const [i, line] of strings.text.split(/\r?\n/).entries()) {
    const m = /^\s*<string\s+name="(\w+)">([^<]{1,40})<\/string>/.exec(line);
    if (!m) continue;
    try {
      plain(m[2], 40);
    } catch {
      continue;
    }
    dictionary.set(m[1], { file: strings.file, line: i + 1, text: m[2], kind: 'tab' });
  }
  const orders = new Map<string, string[]>();
  for (const file of files) {
    if (!/\/layout\/[\w.-]+\.xml$/.test(file.file) || !file.text.includes('/' + id + '"')) continue;
    const groups = new Map<string, string[]>();
    for (const el of file.text.replace(/<!--[\s\S]*?-->/g, '').match(/<include\b[^>]*>/g) ?? []) {
      const layout = el.match(/\blayout="@layout\/(\w+)"/)?.[1];
      const key = el.match(/\bid="@\+?id\/(\w+)"/)?.[1];
      if (key && layout) groups.set(layout, [...(groups.get(layout) ?? []), key]);
    }
    for (const keys of groups.values())
      if (keys.length >= 2 && keys.length <= 6 && keys.includes(id)) orders.set(keys.join(','), keys);
  }
  if (orders.size !== 1) return;
  const [order] = orders.values();
  const bars: UI[][] = [];
  for (const file of files) {
    if (!/\.(kt|java)$/.test(file.file) || /test/i.test(file.file) || !file.text.includes('R.id.' + id + ')'))
      continue;
    const roots = new Map<string, string>(),
      labels = new Map<string, string>(),
      text = new Map<string, UI>();
    const src = file.text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    for (const m of src.matchAll(/\b(\w+)\s*=\s*(\w+)\??\.findViewById(?:<[\w.]+>)?\(R\.id\.(\w+)\)/g)) {
      if (order.includes(m[3])) roots.set(m[3], m[1]);
      else labels.set(m[1], m[2]);
    }
    for (const m of src.matchAll(/\b(\w+)\??\.(?:text\s*=\s*getString|setText)\(R\.string\.(\w+)\)/g)) {
      const item = dictionary.get(m[2]),
        parent = labels.get(m[1]);
      if (!item || !parent) continue;
      text.set(parent, item);
    }
    const items = order.map((key) => text.get(roots.get(key) ?? '')).filter((i): i is UI => !!i);
    const selected = order.indexOf(id);
    if (
      items.length === order.length &&
      items[selected].line === t.result.line &&
      items[selected].text === t.result.text
    )
      bars.push(items);
  }
  if (bars.length === 1) return { kind: 'tabs' as const, items: bars[0], selected: order.indexOf(id) };
}
