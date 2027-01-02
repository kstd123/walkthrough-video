import type { Page } from 'playwright-core';
import type { Opportunity } from './discovery.ts';
import { hash, wait, type Box } from './common.ts';
import { publicCopy } from './privacy.mjs';

type Action = Omit<Opportunity, 'score'> & { score?: number };
type Outcome = { label: string; box: Box; proof: string };
type Privacy = { selectors?: string[]; usernames?: string[] };
type Group = { name: string; index: number };
type Item = { key: string; groups: Group[]; box: Box };
export type ViewEvidence = { origin: string; url: string; items: Item[]; active: string[] };

// Keep user-supplied masking rules local to the observation, outside serializable evidence.
const masks = new WeakMap<ViewEvidence, Privacy>();
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const id = (text: string) => hash(text).slice(0, 20);

// This function executes in the browser. Group visible text nodes, never field values or
// the concatenated innerText of a container (which can include controls and private text).
function observe({ action, selectors }: { action?: Pick<Action, 'kind' | 'target'>; selectors: string[] }) {
  const target = action && action.kind !== 'link' ? document.querySelector(action.target) : null;
  const heading = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  const row = 'li,tr,article,[role=row],[role=listitem],[role=option],[role=gridcell]';
  const skip = 'script,style,noscript,template,svg,nav,footer,[role=navigation],[role=toolbar],' +
    'input,textarea,select,label,output,[contenteditable],[role=textbox],[role=searchbox],' +
    'summary,[role=tab],[role=tablist],time,[role=timer],[role=status],[role=progressbar],' +
    '[hidden],[inert],[aria-hidden=true],[aria-busy=true],[data-private],[data-sensitive],.private';
  const hidden = (el: Element) => el.closest(skip) || selectors.some(s => el.closest(s)) ||
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const index = (el: Element) => {
    let i = 0;
    for (let n = el.previousElementSibling; n; n = n.previousElementSibling) i++;
    return i;
  };
  const path = (el: Element | null) => {
    let key = '';
    while (el && el !== document.body) {
      if (el.id) return '#' + el.id + key;
      key = '/' + el.tagName + index(el) + key;
      el = el.parentElement;
    }
    return key;
  };
  // Count distinct rows, not changing text fragments. A filtered list may retain
  // only one card, so remember possible sibling groups even without a neighbor.
  function groups(el: Element) {
    const item = el.closest(row);
    if (item) return [{ name: path(item.parentElement) + '/' + item.tagName, index: index(item) }];
    const out: Group[] = [];
    const main = el.closest('main,[role=main]') || document.body;
    for (let n: Element | null = el; n && n !== main && out.length < 6; n = n.parentElement) {
      if (!n.matches('div,button,a,[role=button]')) continue;
      const base = path(n.parentElement) + '/' + n.tagName + '.';
      for (const c of n.classList.length ? [...n.classList].slice(0, 3) : [''])
        out.push({ name: base + c, index: index(n) });
    }
    return out;
  }
  const selected = (el: Element) => el.getAttribute('aria-selected') === 'true' ||
    (!el.hasAttribute('aria-selected') && el.matches('[data-state=active],.active,.selected'));
  const active = [...document.querySelectorAll('[role=tab],details[open] > summary')]
    .filter(el => el.matches('summary') || selected(el)).map(path);
  let scope: Element | null = null;
  if (action?.kind === 'tab' && target && selected(target)) {
    const controls = target.getAttribute('aria-controls');
    const panels = [...document.querySelectorAll('[role=tabpanel]')].filter(el => !hidden(el));
    scope = controls ? document.getElementById(controls) :
      panels.find(el => target.id && el.getAttribute('aria-labelledby') === target.id) ??
      (panels.length === 1 ? panels[0] : !panels.length ? document.querySelector('main,[role=main]') : null);
  }
  if (action?.kind === 'detail') scope = target?.closest('details[open]') ?? null;
  if (action?.kind === 'section') scope = target;
  function visibleBox(el: Element, r: DOMRect) {
    const x = Math.max(0, r.left), y = Math.max(0, r.top);
    const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
    if (w < 4 || h < 8 || h < r.height * 0.65 || w < r.width * 0.65) return;
    if (!el.contains(document.elementFromPoint(x + w / 2, y + h / 2))) return;
    return { x, y, w, h };
  }
  // Two equal positions alone can alias a repeating motion. Read the
  // actual effect on the candidate and its ancestors without suppressing
  // unrelated opacity / color effects or changing the result-set counts.
  const motion = new Map<Element,boolean>();
  function moves(node:Element):boolean {
    if (!action) return false;
    if (motion.has(node)) return motion.get(node)!;
    const active=node.getAnimations().some(a=>{
      if (a.playState!=='running' && !a.pending) return false;
      if (!(a.effect instanceof KeyframeEffect)) return false;
      return a.effect.getKeyframes().some(keys=>Object.keys(keys).some(k=>
        /^(transform|translate|scale|rotate|left|top|bottom|right|width|height|inset|margin|padding|offsetPath|offsetDistance|fontSize|lineHeight)/.test(k)
      ));
    }) || (!!node.parentElement && moves(node.parentElement));
    motion.set(node,active);
    return active;
  }
  type Block = { moving:boolean; text: string; groups: Group[]; box: Box; heading: boolean; result: boolean; inScope: boolean; control?: boolean };
  const blocks = new Map<Element, Block>();
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let i = 0; i < 6000 && blocks.size < 120; i++) {
    const node = walker.nextNode();
    if (!node) break;
    const el = node.parentElement;
    const text = node.nodeValue;
    if (!el || !text?.trim() || hidden(el)) continue;
    const item = el.closest(row);
    if (!item && el.closest('header,button,[role=button],[role=search],form')) continue;
    range.selectNodeContents(node);
    const box = visibleBox(el, range.getBoundingClientRect());
    if (!box) continue;
    const title = el.closest(heading);
    const link = el.closest('a[href],[role=link]');
    const block = title ?? el.closest(row + ',a,p,dd,dt,div,section,main,[role=tabpanel],details') ?? el;
    const previous = blocks.get(block);
    if (previous) {
      previous.moving ||= moves(el);
      previous.text = (previous.text + text).slice(0, 512);
      const b = previous.box;
      const x = Math.min(b.x, box.x), y = Math.min(b.y, box.y);
      previous.box = { x, y, w: Math.max(b.x + b.w, box.x + box.w) - x, h: Math.max(b.y + b.h, box.y + box.h) - y };
      continue;
    }
    blocks.set(block, {
      moving:moves(el), text: text.slice(0, 512), box, heading: !!title, result: !!(item || link),
      groups: groups(el), inScope: !!scope?.contains(el),
    });
  }
  // An icon grid can expose names only through accessible labels. They can
  // prove narrowing an existing set, never a new hit or a panel transition.
  if (!action || action.kind === 'search') {
    let scanned = 0;
    for (const el of document.querySelectorAll('button,[role=button],a')) {
      if (blocks.size >= 160 || ++scanned > 2000) break;
      const text = el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('svg title')?.textContent;
      if (!text || blocks.has(el) || hidden(el) || el.closest('header,aside,form,[role=search]')) continue;
      const box = visibleBox(el, el.getBoundingClientRect());
      if (box) blocks.set(el, { moving:moves(el), text: text.slice(0, 180), box, heading: false, result: true,
        groups: groups(el), control: true, inScope: false });
    }
  }
  return { blocks: [...blocks.values()], active, target: target ? path(target) : '', height: innerHeight };
}

type Observation = ReturnType<typeof observe>;
function items(view: Observation): Item[] {
  return view.blocks.map(({ text, box, groups }) => ({
    key: id(normalize(text).replace(/\b\d+(?::\d+)+\b/g, '').replace(/\s+\d+$/, '')),
    groups: groups.map(({ name, index }) => ({ name: id(name), index })), box,
  }));
}
export async function captureView(page: Page, privacy: Privacy = {}): Promise<ViewEvidence> {
  const view = await page.evaluate(observe, { selectors: privacy.selectors || [] });
  const url = new URL(page.url());
  const before = { origin: id(url.origin), url: id(url.href), active: view.active.map(id), items: items(view) };
  masks.set(before, privacy);
  return before;
}

const noise = /^(?:loading|searching|please wait|error|access denied|not found|404|keine (?:treffer|ergebnisse))\b|\b(?:not found|no (?:matching )?(?:matches|results|items|entries|records)|0 (?:results|matches)|nothing found|did not match)\b|暂无|[没沒]有?找到|未找到|无结果|加载中|検索結果なし|見つかりません/i;
const echo = /^(?:(?:your )?(?:search|query|echo|results? for|showing|filter)\b|you (?:searched|typed)|\d+ (?:results?|matches)|搜索|查询|检索|検索|suche|ergebnisse)/i;

function rowCount(rows: Item[], group: string) {
  return new Set(rows.flatMap(row => row.groups.filter(g => g.name === group).map(g => g.index))).size;
}
function identify(before: ViewEvidence, view: Observation, action: Action, url: URL) {
  if (id(url.origin) !== before.origin) return;
  if (action.kind === 'link') {
    if (before.url === id(url.href) || !action.href) return;
    const expected = new URL(action.href, url);
    if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.search !== expected.search ||
        (expected.hash && expected.hash !== url.hash)) return;
  }
  if (['detail', 'tab'].includes(action.kind) && (!view.target || before.active.includes(id(view.target)))) return;
  const term = normalize(action.term || '');
  const after = items(view);
  const candidates = view.blocks.map((b, i) => ({ ...b, ...after[i], text: b.text.trim() }))
    .filter(b => !b.moving && /\p{L}/u.test(b.text) && !noise.test(b.text));
  if (action.kind === 'link') candidates.sort((a, b) => Number(b.heading) - Number(a.heading));
  for (const b of candidates) {
    const old = before.items.filter(item => item.key === b.key);
    let proof: string;
    switch (action.kind) {
      case 'search': {
        const text = normalize(b.text);
        if (!term || !text.includes(term) || echo.test(text)) continue;
        // Static matches need a smaller result set in their own list.
        if (old.length) {
          const filtered = b.groups.some(g => old.some(row => row.groups.some(p => p.name === g.name)) &&
            rowCount(before.items, g.name) > rowCount(after, g.name));
          if (!filtered) continue;
          proof = 'search-filter';
        } else {
          if (b.control || (!b.result && !/\p{L}/u.test(text.replace(term, '')))) continue;
          proof = 'search-match';
        }
        break;
      }
      case 'section': {
        const center = b.box.y + b.box.h / 2;
        if (!b.heading || !b.inScope || Math.abs(center / view.height - 0.5) > 0.25 ||
            old.some(item => Math.abs(item.box.y - b.box.y) < 16)) continue;
        proof = 'section-visible';
        break;
      }
      case 'tab':
      case 'detail':
        if (!b.inScope || old.length) continue;
        proof = action.kind === 'tab' ? 'tab-panel' : 'detail-open';
        break;
      case 'link':
        if (old.length || (!b.heading && b.text.length < 10)) continue;
        proof = 'link-content';
    }
    const label = String(publicCopy(b.text, masks.get(before), '')).replace(/\s+/g, ' ').trim();
    if (!label || /https?:\/\/|[\w-]{32,}|(?:password|token|secret|api.key)\s*[:=]/i.test(label)) continue;
    const chars = Array.from(label);
    return { key: b.key, proof, box: b.box, label: chars.length > 68 ? chars.slice(0, 67).join('').trimEnd() + '…' : label };
  }
}

export async function verifyOutcome(page: Page, before: ViewEvidence, action: Action, timeoutMs = 2200): Promise<Outcome> {
  const deadline = Date.now() + timeoutMs;
  const selectors = masks.get(before)?.selectors || [];
  let previous: ReturnType<typeof identify>;
  let observedAt = 0;
  while (!page.isClosed() && Date.now() < deadline) {
    const view = await page.evaluate(observe, { action: { kind: action.kind, target: action.target }, selectors })
      .catch(() => null); // Navigation may replace the execution context.
    const current = view ? identify(before, view, action, new URL(page.url())) : undefined;
    const now = Date.now();
    if (now > deadline) break;
    if (current && now - observedAt >= 90 && previous?.key === current.key && previous.label === current.label &&
        (['x', 'y', 'w', 'h'] as const).every(k => Math.abs(current.box[k] - previous!.box[k]) <= 1)) {
      const { label, box, proof } = current;
      return { label, box, proof };
    }
    previous = current;
    observedAt = now;
    if (deadline - now < 90) break;
    await wait(100);
  }
  throw Error('No stable visible outcome for ' + action.kind);
}
