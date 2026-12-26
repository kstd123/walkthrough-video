import { hash, type Options } from '../common.ts';
import type { Platform } from '../mobile/plan.ts';
import { extractAndroid } from './android-ui.ts';
import { extractIOS } from './ios-ui.ts';
import { uncomment, type Snapshot } from './snapshot.ts';
import { navigation } from './navigation.ts';
import { directed } from './direction.ts';
import { compose, type Group, type Screen } from './layout.ts';
import type { Site, UI, Transition, NativeFile } from './evidence.ts';
import { plain } from './validate.ts';

function safe(s: unknown, limit = 110) {
  try {
    plain(s, limit);
    return true;
  } catch {
    return false;
  }
}
function product(files: NativeFile[]) {
  for (const re of [
    /^\s*resValue\s*\(?\s*["']string["'],\s*["']app_name["'],\s*["']([^"']{1,36})["']/m,
    /<string\s+name="app_name">([^<]{1,36})<\/string>/,
    /<key>CFBundleDisplayName<\/key>\s*<string>([^<$]{1,36})<\/string>/,
    /\bstruct\s+(\w{1,36})\s*:\s*App\s*\{/,
  ]) {
    const brands = new Set(
      files.map((f) => f.text.match(re)?.[1]).filter((s): s is string => !!s && safe(s, 36)),
    );
    if (brands.size === 1) return [...brands][0];
  }
}
function same(a: UI, b: UI) {
  return a.file === b.file && a.line === b.line && a.text === b.text;
}
function change(t: Transition, snap: Snapshot) {
  return [t.action, t.action.resource, t.via, t.result, t.result.resource, t.before, t.before?.resource]
    .filter((r): r is Site => !!r)
    .filter(snap.isAdded)
    .map(({ file, line }) => ({ file, line }));
}
function plainSite(u: UI) {
  return {
    file: u.file,
    line: u.line,
    id: u.id,
    kind: u.kind,
    text: u.text,
    resource: u.resource,
    condition: u.condition,
    container: u.container,
    group: u.group,
    selected: u.selected,
    icon: u.icon,
  };
}
function terms(task: string, brand?: string) {
  const quoted: string[] = [];
  let text = task.normalize('NFKC').toLowerCase().replace(
    /"[^"]+"|“[^”]+”|„[^“]+“|「[^」]+」|『[^』]+』|‘[^’]+’|(?<![\p{L}\p{N}])'[^']+'(?![\p{L}\p{N}])/gu,
    label => { quoted.push(label.slice(1, -1).trim()); return ' '; },
  );
  if (brand) text = text.replaceAll(brand.normalize('NFKC').toLowerCase(), ' ');
  const words = text
    .replace(/(?:60|30)\s*(?:フレーム|bildern?(?: pro sekunde)?)/gu, ' ')
    .replace(
      /(?<![\p{L}\p{N}])(?:how|me|tutorial|record|demonstrate|zeige?|mir|bitte|erstelle?|ein(?:e[nrms]?)?|anleitung|videoanleitung|für|der|die|das|dem|den|im|mit|von|aus|und|hochformat|querformat|quadratisch|änderungen?|funktion|neue[nrms]?|beide|quellcode|diese[nrms]?)(?![\p{L}\p{N}])/gu,
      ' ',
    )
    .replace(/チュートリアル|操作手順|使い方|操作|(?:タップ|クリック)(?:する|して)?|見せて|紹介して|作成して|ください|今回の変更|新機能|縦長|縦向き|横長|横向き|正方形|動画|両方|両端末/gu, ' ')
    .replace(
      /4k|1080p|(?:60|30)\s*(?:fps|帧)|9:16|16:9|1:1|\b(?:app|git|diff|this|ios|iphone|android|both|from|new|change[s]?|a|an|to|of|feature|create|build|switch|source|code|demo|video|render|make|show|the|and|for|in|portrait|landscape|square|using|walkthrough|on|latest|please|turn|into|product)\b|给我|本次|这次|到|这次的|这个|当前|最新|新增|生成|制作|展示|演示|请|把|为|从|用|的|源码|功能|变更|一条|两条|一键|和|双端|两端|安卓|视频|竖屏|横屏|方形|出片|点击|切换到|进入|修改|改动|根据|直接|项目|录制|电影级|无设备|手机端|移动端/gu,
      ' ',
    )
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word && !/^(?:の|を|で|に|から)$/.test(word));
  return { words, quoted };
}
function select(
  task: string,
  brand: string | undefined,
  candidates: Transition[],
  o: Options,
  snap: Snapshot,
) {
  const hint = ' Run studio inspect, then choose a matching --pick with its digest or provide --direction.';
  if (o.pick !== undefined) {
    const matches = candidates.filter((t) => token(t, snap) === o.pick);
    if (matches.length !== 1) throw Error('Unknown or stale candidate.' + hint);
    return matches[0];
  }
  const { words, quoted } = terms(task, brand);
  const rank = candidates
    .map((t) => {
      const target = [t.action.text, t.result.text].map((v) => v.normalize('NFKC').toLowerCase());
      if (quoted.some(label => !target.includes(label))) return { t, score: -1 };
      const fields = [t.action.id, t.result.id, t.action.container, t.destination].join(' ').toLowerCase();
      let score = 0;
      for (const word of words) {
        if (target.includes(word)) score += 5;
        else if (target.some((s) => s.includes(word))) score += 3;
        else if (fields.includes(word)) score += 1;
        else return { t, score: -1 };
      }
      return { t, score };
    })
    .filter((q) => q.score >= 0)
    .sort((a, b) => b.score - a.score);
  if (!rank.length) throw Error('Unsupported request or no grounded transition in this change.' + hint);
  if (rank.length > 1 && rank[1].score === rank[0].score)
    throw Error('Multiple possible actions for this request.' + hint);
  return rank[0].t;
}
function token(t: Transition, snap: Snapshot) {
  return hash(JSON.stringify([snap.digest, t])).slice(0, 20);
}
function tint(t: Transition, items: UI[], p: Platform) {
  const values = [t.action.background, t.result.color, t.action.color, ...items.map((u) => u.color)];
  return (
    values.find((v) => {
      if (!v || !/^#[a-f0-9]{6}$/i.test(v)) return false;
      const rgb = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
      return Math.max(...rgb) - Math.min(...rgb) > 54 && rgb[0] * 0.3 + rgb[1] * 0.6 + rgb[2] * 0.1 < 170;
    }) ?? (p === 'ios' ? '#1265cf' : '#465bdd')
  );
}
function automatic(
  t: Transition,
  elements: UI[],
  transitions: Transition[],
  p: Platform,
  files: NativeFile[],
  brand?: string,
) {
  const { action, result, before } = t;
  const source = elements.filter((u) => u.file === action.file && safe(u.text));
  const title = source.find(
    (u) =>
      u.kind === 'title' &&
      (!u.container || u.container === action.container || action.file.endsWith('.xml')),
  );
  const head = brand ?? (title && safe(title.text, 36) ? title.text : p === 'ios' ? 'iOS' : 'Android');
  const accent = tint(t, source, p);
  const style = {
    platform: p,
    brand: head,
    accent,
    title: action.text,
    result: result.text,
    durationMs: t.durationMs,
  };
  if (t.kind === 'select' && action.kind === 'input') {
    const items = transitions
      .filter((q) => q.kind === 'select' && same(q.action, action))
      .map((q) => q.result);
    const selected = items.findIndex((u) => same(u, result));
    if (selected <= 0) throw Error('Use --direction to choose an explicit starting state for this slider');
    const screen = (idx: number): Screen => ({
      groups: [{ kind: 'slider', heading: action, selected: idx, items }],
    });
    return {
      scene: compose(style, screen(0), screen(selected), result, result),
      assumptions: ['First step selected initially. Entry is visible in this example.'],
    };
  }
  if (action.kind === 'row' && action.file.endsWith('.xml')) {
    const prefix = action.container?.split('_').slice(0, -1).join('_');
    const siblings = source.filter(
      (u) =>
        u.kind === 'row' &&
        ((action.group && action.group === u.group) ||
          (!action.group && prefix && u.container?.startsWith(prefix + '_'))),
    );
    const items = siblings.some((u) => same(u, action)) && siblings.length <= 6 ? siblings : [action];
    const from: Screen = {
      header: title,
      groups: [
        {
          kind: items.length > 1 ? 'choices' : 'links',
          items,
          selected: items.findIndex((u) => u.selected === true),
        },
      ],
    };
    const rest = source
      .filter(
        (u) =>
          u.line > Math.max(...items.map((item) => item.line)) &&
          u.kind === 'row' &&
          !u.condition &&
          /^(?:btn|link|action)_/.test(u.container ?? ''),
      )
      .slice(0, Math.max(0, 9 - items.length));
    if (rest.length) from.groups.push({ kind: 'links', items: rest });
    const bar = navigation(t, files);
    const into: Screen = bar
      ? { redacted: true, groups: [bar] }
      : t.kind === 'modal'
        ? { ...from, groups: [...from.groups, { kind: 'sheet', items: [result] }] }
        : { groups: [{ kind: 'copy', items: [{ ...result, kind: 'title' }] }] };
    return {
      scene: compose(style, from, into, action, result),
      assumptions: [
        'Focused excerpt. Source defaults may differ from runtime selection.',
        ...(bar ? ['Navigation reconstructed from linked resources. Dynamic content redacted.'] : []),
      ],
    };
  }
  const visible = source.filter(
    (u) =>
      u.container === action.container &&
      !u.condition &&
      !same(u, action) &&
      !same(u, result) &&
      !(before && same(u, before)) &&
      u.kind !== 'image' &&
      u.kind !== 'icon',
  );
  const details = visible
    .filter((u) => u.line < action.line && ['text', 'label', 'title'].includes(u.kind))
    .slice(-5);
  const rows = visible.filter((u) => u.line > action.line && (u.kind === 'row' || u.kind === 'text'));
  const replacesButton = !!before && same(before, action);
  const groups = (after: boolean) => {
    const out: Group[] = [];
    const status = replacesButton ? undefined : after ? result : before;
    const top = details.slice();
    if (status && t.kind !== 'modal' && status.line <= action.line) top.push(status);
    if (top.length) out.push({ kind: 'copy', items: top });
    const switchControl = action.kind === 'switch';
    out.push({
      kind: switchControl ? 'switch' : 'button',
      items: [
        replacesButton && after
          ? { ...action, ...result }
          : after && action.disabledAfter
            ? { ...action, background: '#e8e9ec', color: '#8e919a' }
            : action,
      ],
      selected: switchControl && after !== !!action.selected ? 0 : undefined,
    });
    if (status && t.kind !== 'modal' && status.line > action.line)
      out.push({ kind: 'copy', items: [status] });
    if (rows[0]?.kind === 'row')
      out.push({ kind: 'rows', items: rows.slice(0, rows[1]?.kind === 'text' ? 10 : 5) });
    if (after && t.kind === 'modal') out.push({ kind: 'sheet', items: [result] });
    return out;
  };
  const from: Screen = { groups: groups(false) };
  const into: Screen =
    t.kind === 'navigate'
      ? {
          groups: [
            {
              kind: 'copy',
              items: [
                result,
                ...elements
                  .filter(
                    (u) =>
                      u.file === result.file &&
                      u.container === result.container &&
                      !same(u, result) &&
                      !u.condition &&
                      u.kind === 'text' &&
                      safe(u.text),
                  )
                  .slice(0, 4),
              ],
            },
          ],
        }
      : { groups: groups(true) };
  return {
    scene: compose(style, from, into, action, result),
    assumptions: ['Visible labels and interaction are source-derived. Layout and timing are approximations.'],
  };
}
// A paired control and result establish a transition, not a complete screen.
// Flag missing surrounding content without exporting source literals or bodies.
function staticReview(step: Transition, visible: Set<string>, files: NativeFile[]) {
  const relevant = files.filter(f => [step.action.file, step.result.file].includes(f.file));
  let collections = false;
  const groups = new Map<string, Set<string>>();
  for (const { file, text } of relevant) {
    for (const line of uncomment(file, text).split('\n')) {
      if (/^\s*(?:\/\/|\/\*|\*|<!--)/.test(line)) continue;
      if (
        /\b(?:ForEach|LazyColumn|LazyRow|LazyVerticalGrid|LazyHorizontalGrid|RecyclerView|ListView|UITableView|UICollectionView)\s*[(<{]/.test(line) ||
        (/\.swift$/i.test(file) && /\bList\s*[({]/.test(line)) ||
        /<(?:[\w.]+\.)?(?:RecyclerView|ListView|FlatList|SectionList)\b/.test(line)
      )
        collections = true;
      // Repeated calls with multiple string arguments often represent
      // authored rows. A single isolated string is too weak a signal.
      const call = /^\s*([\w.]+)\s*\(/.exec(line);
      if (!call) continue;
      const literals = [...line.matchAll(/"([^"\\\n]{2,120})"/g)];
      if (literals.length < 2) continue;
      const group = groups.get(call[1]) ?? new Set<string>();
      if (group.size < 80) group.add(literals[0][1]);
      groups.set(call[1], group);
    }
  }
  const missing = [...groups.values()].some(labels =>
    labels.size >= 3 && [...labels].filter(label => !visible.has(label)).length >= Math.max(3, labels.size * 0.6));
  if (missing || (collections && visible.size < 4))
    return ['The static scene may omit repeated content. Trace the layout and supply a source-bound tutorial recipe.'];
  return [];
}

export function reconstruct(snap: Snapshot, p: Platform, o: Options, task: string, inspect: boolean) {
  const files = snap.collect(p);
  const brand = product(files);
  const base = { ...snap.evidence, digest: snap.digest };
  const changedFiles = files.filter((f) => snap.changed.has(f.file));
  const extraction = p === 'ios' ? extractIOS(files) : extractAndroid(files);
  const elements = extraction.elements.filter((u) => safe(u.text));
  const candidates = extraction.transitions.filter(
    (t) => safe(t.action.text) && safe(t.result.text) && change(t, snap).length,
  );
  const evidence = {
    ...base,
    brand,
    filesRead: files.length,
    warnings: [...snap.warnings, ...(extraction.warnings ?? [])],
  };
  if (inspect)
    return {
      scenes: [],
      evidence: {
        ...evidence,
        changed: changedFiles.map((f) => ({ file: f.file, addedLines: f.added.length })),
        candidates: candidates.map((t) => ({
          pick: token(t, snap),
          kind: t.kind,
          action: plainSite(t.action),
          via: t.via,
          result: plainSite(t.result),
          assertion: t.assertion,
          changed: change(t, snap),
        })),
        controls: elements.slice(0, 300).map(plainSite),
        truncated: elements.length > 300,
      },
    };
  if (o.direction) {
    const { scenes, steps, refs } = directed(o.direction, snap, p, elements, candidates);
    return { scenes, evidence: { ...evidence, adapter: 'agent', brand: scenes[0].brand, steps, refs } };
  }
  const step = select(task, brand, candidates, o, snap);
  const { scene, assumptions } = automatic(step, elements, extraction.transitions, p, files, brand);
  return {
    scenes: [scene],
    evidence: {
      ...evidence,
      adapter: 'static',
      review: staticReview(step, new Set(scene.layers.flatMap(layer => layer.text ? [layer.text] : [])), files),
      pick: token(step, snap),
      assumptions,
      steps: [{ ...step, changed: change(step, snap) }],
    },
  };
}
