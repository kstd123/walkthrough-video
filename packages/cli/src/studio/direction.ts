import type { Platform } from '../mobile/plan.ts';
import type { Options } from '../common.ts';
import { type Snapshot, readLocal } from './snapshot.ts';
import type { Site, UI, Transition } from './evidence.ts';
import { compose, groupKinds, type Group, type Screen } from './layout.ts';
import { plain } from './validate.ts';

export function object(raw: unknown, keys?: string[]): Options {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.getPrototypeOf(raw) !== Object.prototype ||
    (keys && Object.keys(raw).some((k) => !keys.includes(k)))
  )
    throw Error('Invalid Studio direction or unknown field');
  return raw;
}
export function list(raw: unknown, n: number) {
  if (!Array.isArray(raw) || !raw.length || raw.length > n) throw Error('Invalid Studio direction list');
  return raw;
}
export function site(raw: unknown): Site {
  const s = object(raw, ['file', 'line']);
  return { file: s.file, line: s.line };
}
export function literal(line: string, text: string) {
  const content = line
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll("\\'", "'");
  if (/^\s*<string\s/.test(content) && content.includes('>' + text + '</string>')) return true;
  if (/^\s*"(?:[^"\\]|\\.)+"\s*=\s*"/.test(content)) return content.trim().endsWith('= "' + text + '";');
  if (/^(?:@|\?attr\/)/.test(text)) return false;
  if (/<(?:Text|Button|TextInput|Label)(?:\s[^>]*)?>/.test(content) && content.includes('>' + text + '</'))
    return true;
  const display =
    /(?:\b(?:Text|Button|Label|Toggle|TextField|setTitle|setText|TextSpan|navigationTitle|titleLabel|headerTitle|AppBar)\s*\(\s*(?:text\s*[:=]\s*)?@?|(?:\.text|android:text|android:hint|title|placeholder|label)\s*=\s*@?)(["'])(.*?)\1/g;
  return [...content.matchAll(display)].some((m) => m[2] === text);
}
// Host agents reason over arbitrary project-specific control flow. This small declarative
// language supplies semantic groups only. No JSX, template evaluation, assets or coordinates.
export function directed(
  file: string,
  snap: Snapshot,
  platform: Platform,
  elements: UI[],
  candidates: Transition[],
) {
  const d = object(JSON.parse(readLocal(file)), [
    'version',
    'platform',
    'digest',
    'brand',
    'accent',
    'refs',
    'shots',
  ]);
  if (d.version !== 1 || d.platform !== platform || d.digest !== snap.digest)
    throw Error('Direction does not match the selected platform and source digest');
  plain(d.brand, 36);
  if (!/^#[a-f0-9]{6}$/i.test(d.accent)) throw Error('Use a six-digit accent color');
  const refs = new Map<string, UI>();
  const entries = Object.entries(object(d.refs));
  if (entries.length > 128) throw Error('Too many references');
  for (const [key, item] of entries) {
    if (!/^[a-zA-Z]\w{0,39}$/.test(key)) throw Error('Invalid reference name');
    const v = object(item, ['file', 'line', 'text', 'icon', 'kind']);
    plain(v.text, 110);
    if (v.icon !== undefined) plain(v.icon, 36);
    if (v.kind !== undefined && !['title', 'label', 'row', 'text', 'button'].includes(v.kind))
      throw Error('Invalid label kind');
    const source = { file: v.file, line: v.line };
    const line = snap.at(source, platform);
    const matched = elements.find((u) => u.file === v.file && u.line === v.line && u.text === v.text);
    if (/(?:build\.gradle(?:\.kts)?|Info\.plist)$/.test(source.file) || (!matched && !literal(line, v.text)))
      throw Error('Unverified UI label for ' + key);
    refs.set(key, {
      ...matched,
      ...source,
      kind: v.kind ?? matched?.kind ?? 'text',
      text: v.text,
      icon: v.icon ?? matched?.icon,
    });
  }
  const get = (k: string) => {
    const u = refs.get(k);
    if (!u) throw Error('Unknown label reference');
    return u;
  };
  function screen(raw: unknown): Screen {
    const sc = object(raw, ['header', 'groups', 'redacted']);
    if (sc.redacted !== undefined && typeof sc.redacted !== 'boolean') throw Error('Invalid redaction flag');
    const groups = list(sc.groups, 16).map((g): Group => {
      const v = object(g, ['kind', 'items', 'selected', 'heading']);
      if (!groupKinds.includes(v.kind)) throw Error('Unsupported layout group');
      if (sc.redacted && v.kind !== 'tabs') throw Error('Redacted content can only have navigation tabs');
      const items = list(v.items, 20).map(get);
      const selected = v.selected === undefined ? undefined : items.indexOf(get(v.selected));
      if (selected === -1) throw Error('Selection missing from group');
      return { kind: v.kind, items, selected, heading: v.heading === undefined ? undefined : get(v.heading) };
    });
    if (groups.filter((g) => g.kind === 'tabs').length > 1) throw Error('Use one tab bar');
    return { header: sc.header === undefined ? undefined : get(sc.header), groups, redacted: sc.redacted };
  }
  const steps: Options[] = [];
  const scenes = list(d.shots, 6).map((raw) => {
    const v = object(raw, [
      'title',
      'result',
      'action',
      'feedback',
      'via',
      'assertion',
      'before',
      'after',
      'context',
      'durationMs',
    ]);
    const action = get(v.action),
      result = get(v.feedback),
      via = site(v.via);
    const statement = snap.at(via, platform);
    if (
      !/\.(?:kt|java|swift|m|mm|jsx|tsx|dart|xib|storyboard|xml)$/.test(via.file) ||
      !(via.file.endsWith('.xml') ? /onClick=|<action\b/.test(statement) : /[=(\[\]{]/.test(statement))
    )
      throw Error('Select a concrete handler or state update as via');
    const known = candidates.filter((c) => c.via.file === via.file && c.via.line === via.line);
    const matches = (a: UI, b: UI) =>
      ((a.file === b.file && a.line === b.line) ||
        (a.resource?.file === b.file && a.resource.line === b.line)) &&
      a.text === b.text;
    const linked = known.find(
      (c) =>
        matches(c.result, result) &&
        (matches(c.action, action) || (c.kind === 'select' && matches(c.result, action))),
    );
    if (known.length && !linked)
      throw Error('Direction conflicts with the source transition at this handler');
    const assertion = v.assertion === undefined ? undefined : site(v.assertion);
    if (assertion) {
      const proof = snap.at(assertion, platform, true);
      const asserted = candidates.filter(
        (c) => c.assertion?.file === assertion.file && c.assertion.line === assertion.line,
      );
      if (asserted.length && (!linked || !asserted.includes(linked)))
        throw Error('Assertion belongs to a different source transition');
      if (!/test|spec/i.test(assertion.file) || !/assert|expect|check|withText|isDisplayed/i.test(proof))
        throw Error('Expected a UI assertion');
      if (
        linked?.assertion &&
        (linked.assertion.file !== assertion.file || linked.assertion.line !== assertion.line)
      )
        throw Error('Mismatched UI assertion');
    }
    const bound = [action, action.resource, via, result, result.resource]
      .filter((a): a is Site => !!a)
      .filter(snap.isAdded);
    if (!bound.length)
      throw Error('Direction does not touch any added production line in the selected change');
    if (v.context !== undefined) plain(v.context, 160);
    const a = screen(v.before),
      b = screen(v.after);
    for (const g of b.groups) {
      if (!['choices', 'tabs', 'slider'].includes(g.kind)) continue;
      const i = g.items.indexOf(result);
      if (i >= 0 && i !== g.selected) throw Error('Visible feedback must match the selected item');
      if (
        i >= 0 &&
        a.groups.some((h) => h.kind === g.kind && h.selected !== undefined && h.items[h.selected] === result)
      )
        throw Error('Feedback was already selected');
    }
    for (const g of a.groups) {
      if (
        ['choices', 'tabs', 'slider'].includes(g.kind) &&
        g.selected !== undefined &&
        g.items[g.selected] === action
      )
        throw Error('Action was already selected');
    }
    steps.push({
      action,
      via,
      result,
      assertion,
      link: linked ? 'static' : 'agent-interpreted',
      context: v.context,
      redacted: !!(a.redacted || b.redacted),
      changed: bound.map(({ file, line }) => ({ file, line })),
    });
    return compose(
      {
        platform,
        brand: d.brand,
        accent: d.accent,
        title: v.title ?? action.text,
        result: v.result ?? result.text,
        durationMs: v.durationMs,
      },
      a,
      b,
      action,
      result,
    );
  });
  return { scenes, steps, refs: Object.fromEntries(refs) };
}
