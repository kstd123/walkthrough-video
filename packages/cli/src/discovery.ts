import type { Page } from 'playwright-core';
import { publicCopy } from './privacy.mjs';
import { isReadOnlyLabel, isReadOnlyUrl } from './url-guard.ts';

export type Opportunity = {
  kind: 'search' | 'tab' | 'detail' | 'link' | 'section';
  target: string;
  label: string;
  term?: string;
  href?: string;
  score: number;
};
export type ProductView = {
  title: string;
  heading: string;
  description: string;
  lang: string;
  candidates: Opportunity[];
  blocked?: string;
};
type Privacy = { selectors?: string[]; usernames?: string[] };
type Sample = { value: string; score: number };
type Signals = { action?: string; hint?: string; limit?: number; minimum?: number };

// One passive snapshot. Keep page-provided strings separate from the safety
// policy and never return field values, scripts or the full document.
function snapshot(selectors: string[]) {
  const clean = (s?: string | null) => (s || '').trim().replace(/\s+/g, ' ');
  const masked = ['[data-private]', '[data-sensitive]', '.private', ...selectors];
  const privateNode = (el: Element) => masked.some(s => el.closest(s) || el.querySelector(s));
  const chrome = 'nav,header,aside,[role=navigation],[role=banner],[role=complementary]';
  const ignored = 'footer,[role=contentinfo],[hidden],[inert],[aria-hidden=true],[aria-disabled=true],:disabled';
  const position = (el: Element) => {
    if (el.closest(ignored) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.left >= innerWidth || r.right <= 0) return;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    if (r.bottom <= 0 || r.top >= innerHeight) {
      // A lower section can be reached by scrolling. Off-canvas menus and
      // clipped content cannot be treated as visible sections.
      if (r.bottom <= 0 || r.top + scrollY >= document.documentElement.scrollHeight) return;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const style = getComputedStyle(p);
        if (style.position === 'fixed') return;
        if (/hidden|clip/.test(style.overflowY) && p.getBoundingClientRect().bottom <= r.top) return;
      }
      return 'below';
    }
    const hit = document.elementFromPoint((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y);
    return hit && el.contains(hit) ? 'visible' : undefined;
  };
  const text = (el: HTMLElement) => clean(el.innerText);
  const find = (s: string) => document.querySelectorAll<HTMLElement>(s);
  function first(s: string) {
    for (const el of find(s)) if (position(el) === 'visible' && !privateNode(el) && text(el)) return text(el);
    return '';
  }
  const heading = first('main h1,[role=main] h1') || first('h1,[role=heading][aria-level="1"]');
  const gate = first(':is([aria-modal=true],dialog[open],[role=dialog]) :is(h1,h2,[role=heading])') ||
    heading || first('h2,[role=heading]') || document.title;
  let blocked = '';
  if (/captcha|verify (?:that )?you(?: are|'re) (?:a )?human|are you (?:a )?(?:human|robot)|checking your browser|人机验证|安全验证|验证码|ロボットでは|sicherheitsüberprüfung/i.test(gate) ||
      [...find('iframe[title*="captcha" i],[role=dialog][aria-label*="captcha" i]')].some(e => position(e) === 'visible'))
    blocked = 'Human verification required';
  else if (/^(?:please )?(?:sign[ -]?in|log[ -]?in|authentication required|access denied)\b|^(?:请先?|需要)?(?:登录|登入)|^ログイン|^anmelden\b/i.test(gate) ||
      [...find('input[type=password],input[autocomplete=one-time-code]')].some(e => position(e) === 'visible'))
    blocked = 'Authentication required';

  // Prefer stable, unique attributes and never persist an arbitrary text or
  // URL literal as a selector. Duplicate attributes fall back to a CSS path.
  function locator(el: HTMLElement) {
    const parts: string[] = [];
    for (let n: HTMLElement | null = el; n; n = n.parentElement) {
      const tag = CSS.escape(n.localName);
      for (const attr of ['id', 'data-testid', 'data-test', 'data-demo', 'name']) {
        const value = n.getAttribute(attr);
        if (!value || !/^[a-zA-Z][\w-]{0,47}$/.test(value) || /\d{4}|[a-f\d]{8}/i.test(value)) continue;
        const sel = attr === 'id' ? '#' + value : tag + '[' + attr + '="' + value + '"]';
        if (document.querySelectorAll(sel).length === 1) return [sel, ...parts].join(' > ');
      }
      let index = 1;
      for (let p = n.previousElementSibling; p; p = p.previousElementSibling) if (p.localName === n.localName) index++;
      parts.unshift(tag + ':nth-of-type(' + index + ')');
      if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
    }
    return parts.join(' > ');
  }
  const rows: (Opportunity & Signals & { signals: string })[] = [];
  const samples: Sample[] = [];
  if (!blocked) {
    // A large table of contents must not exhaust the budget for the main UI.
    for (const el of [...find('input,[role=tab],details>summary'), ...find('a[href]:not([role=tab]),h2,h3,[role=heading]')]) {
      if (rows.length >= 160) break;
      const pos = position(el);
      if (!(el instanceof HTMLElement) || !pos || privateNode(el) || el.isContentEditable || el.matches('[formaction],[formmethod]') ||
          el.parentElement?.closest('a[href],button,summary,[role=button],[role=tab]')) continue;
      const inChrome = !!el.closest(chrome);
      let score = (pos === 'visible' ? 14 : 0) + (inChrome ? -16 : el.closest('main,[role=main]') ? 6 : 0);
      const attr = (name: string) => el.getAttribute(name) || '';
      const refs = (name: string) => attr(name).split(/\s+/).map(id => document.getElementById(id)).filter(e => !!e);
      const names = refs('aria-labelledby');
      if (names.some(privateNode)) continue;
      const named = clean(names.map(e => e.textContent).join(' '));
      const aria = clean(attr('aria-label')) || named;
      let label = text(el) || aria || clean(el.title);
      let fieldLabel = '';
      let kind: Opportunity['kind'];
      const extra: Signals & { href?: string } = {};
      if (el instanceof HTMLInputElement) {
        // Search terms and their target field must be observable together.
        if (pos !== 'visible' || !['text', 'search'].includes(el.type) || el.readOnly || el.value || el.maxLength === 0 ||
            (el.autocomplete && !['off', 'on'].includes(el.autocomplete))) continue;
        const labels = [...el.labels || []];
        if (labels.some(privateNode)) continue;
        const hint = clean(el.placeholder);
        fieldLabel = clean(labels.map(text).join(' '));
        label = aria || fieldLabel || hint || clean(el.title);
        const purpose = [label, hint, el.name, el.id].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
        if (el.type !== 'search' && attr('role') !== 'searchbox' && !el.closest('[role=search],search') &&
            !/\b(?:search|find|filter|look ?up|suche[n]?|finden|filtern|rechercher)\b|搜索|搜寻|查询|查找|检索|筛选|検索|探す/i.test(purpose)) continue;
        if (el.form) {
          if (el.form.method !== 'get' || [...el.form.elements].some(n => n !== el && n.matches(
            'input:not([type=submit],[type=button],[type=hidden]),textarea,select'))) continue;
          extra.action = el.form.action;
        }
        extra.hint = [hint, ...refs('aria-describedby').filter(e => !privateNode(e) && position(e) === 'visible').map(text)].join(' ');
        extra.limit = el.maxLength;
        extra.minimum = el.minLength;
        kind = 'search';
        score += 110;
      } else if (el instanceof HTMLAnchorElement) {
        if (!attr('href').trim() || attr('href').trim() === '#' || el.href === location.href || el.closest('form') ||
            el.origin !== location.origin || el.hasAttribute('download') || el.hasAttribute('ping') ||
            !['', '_self'].includes(el.target || document.querySelector('base')?.target || '') ||
            el.closest('[aria-current=page]') || (el.pathname === '/' && !el.search && !el.hash)) continue;
        if (/\.(?:js|mjs|css|txt|json|xml|svg|zip|pdf|png|jpeg|jpg|gif|webp|webm|mp4)$/i.test(el.pathname)) continue;
        if (/\.{3}$|…$/.test(label) && el.title.startsWith(label.replace(/(?:\.{3}|…)$/, '').trim()))
          label = clean(el.title);
        extra.href = el.href;
        kind = 'link';
        score += el.closest('article,li,[role=listitem]') && !inChrome ? 67 : 62;
      } else if (attr('role') === 'tab') {
        if (attr('aria-selected') === 'true' || attr('aria-current') === 'page' ||
            (!attr('aria-selected') && el.matches('[data-state=active],.active,.selected')) ||
            el.closest('a,form') || el.matches('button[type=submit],button[type=reset],button[form],input,select,textarea,summary')) continue;
        kind = 'tab';
        // A tabbed panel is often the demonstration itself. A long disclosure
        // (e.g. an accessibility warning) above it is normally ancillary.
        score += 98;
      } else if (el.localName === 'summary') {
        if (el.parentElement?.hasAttribute('open') || el.closest('a,form') ||
            el !== el.parentElement?.querySelector(':scope > summary')) continue;
        kind = 'detail';
        score += label.length > 64 ? 36 : 78;
      } else {
        if (inChrome || el.closest('a,button,form,summary') || attr('aria-level') === '1' || label === heading) continue;
        kind = 'section';
        score = pos === 'below' ? 34 : 20;
      }
      if (kind !== 'section' && el.querySelector('a[href],input,button,select,textarea,[role=button],[role=tab]')) continue;
      const signals = [...new Set([kind, label, aria, named, fieldLabel, el.id, el.title, attr('name'), attr('data-test'),
        attr('data-testid'), attr('data-demo'), attr('aria-controls'), attr('data-action'), extra.hint].filter(Boolean))].join(' ');
      if (label.length > 160 || signals.length > 600) continue;
      rows.push({ kind, target: locator(el), label, score, signals, ...extra });
    }
    if (rows.some(r => r.kind === 'search')) {
      const lists = 'li,[role=listitem],[role=option],[role=gridcell],tbody td:first-child';
      const main = 'main,[role=main]';
      const repeated = (el: Element) => [el.nextElementSibling, el.previousElementSibling].some(n =>
        n && n.localName === el.localName && (!n.classList.length && !el.classList.length ||
          [...el.classList].some(c => n.classList.contains(c))));
      const sources = lists + ',article h2,article h3,main h3,main strong,a,button,[role=button],[aria-label],[title],:is(' + main + ') div';
      for (const el of find(sources)) {
        if (samples.length >= 120) break;
        if (!(el instanceof HTMLElement)) continue;
        if (el.isContentEditable || el.closest(chrome + ',form,input,textarea,label,select,[role=tablist],details')) continue;
        const row = repeated(el);
        if (el.localName === 'div' && !row && !el.matches('[aria-label],[title],[role]')) continue;
        if (position(el) !== 'visible' || privateNode(el)) continue;
        const item = el.matches(lists) || el.closest('article');
        const group = row || [el.parentElement, el.parentElement?.parentElement].some(n => !!n && repeated(n));
        const icon = !text(el);
        if (!item && !group && (icon || el.matches('button,[role=button]'))) continue;
        // innerText includes transparent descendants. Never derive a query from
        // an invisible label in an otherwise visible row.
        if (!icon && [...el.querySelectorAll('span,strong,b,em,a,div')].some(child =>
          child.textContent?.trim() && !child.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) continue;
        const value = icon ? clean(el.getAttribute('aria-label') || el.title || el.querySelector('svg title')?.textContent)
          : clean(el.innerText.split('\n').find(s => /\p{L}/u.test(s)));
        if (value.length < 2 || value.length > 120) continue;
        const score = (el.closest(main) ? 5 : 0) + (item ? 8 : 0) + (group ? 6 : 0) +
          (el.closest('[role=grid],[role=listbox]') ? 6 : 0) + (value.includes(' ') ? 2 : 0) -
          (/\d/.test(value) ? 6 : 0) - (value.length > 65 ? 4 : 0);
        samples.push({ value, score });
      }
    }
  }
  return { title: document.title, heading, lang: document.documentElement.lang,
    description: document.querySelector<HTMLMetaElement>('meta[name=description]')?.content || first('main p,[role=main] p'),
    blocked, rows, samples, url: location.href };
}

const chromeLabel = /^(?:home|back|next|more|menu|skip (?:to )?.*|close|language|help|support|contact(?: us)?|about(?: us)?|learn(?: more)?|read more|index(?: of .*)?|sign up|register|首页|主页|帮助|联系我们|返回|更多|ホーム|ヘルプ|startseite|hilfe)$/i;
const junk = /\b(?:cookies?|terms(?: of (?:use|service))?|privacy|copyright|newsletter|legal|impressum|datenschutz|download|log ?in|sign ?in|sponsors?|donate)\b|隐私|条款|登录|注册|下载|プライバシー|ログイン|利用規約/i;
const stop = /^(?:the|and|of|on|in|for|to|from|all|new|our|your|my|with|see|view|details|show|open|search|find|filter|featured|popular|results?|items?|list|select|try|browse|explore|getting|started|docs|overview|reference|guide|more|der|das|die|und|全部|搜索|查看|详情|検索|詳細)$/i;

// Reject the entire source before splitting it. Extracting the local part of
// an email, for example, would otherwise defeat the privacy check.
const allowed = (s: string, privacy: Privacy) => !!publicCopy(s, privacy, '') &&
  !/https?:\/\/|[\w-]{32,}/i.test(s) && isReadOnlyLabel(s) && !junk.test(s);

export function searchTerm(samples: Sample[], field:Signals, privacy:Privacy={}) {
  return rankedTerms(samples,field,privacy)[0];
}

function rankedTerms(samples: Sample[], { hint, limit = -1, minimum = -1 }: Signals, privacy: Privacy = {}) {
  const example = hint?.match(/(?:\be\.g\.|\bfor example|\btry\b|例如|比如|例[:：]|z\.\s?b\.)[\s:：,，"'“「]*(.+)/i)?.[1];
  const sources = example ? [{ value: example, score: 100 }, ...samples] : samples;
  const seen = new Set<string>();
  const terms = new Map<string, { text: string; score: number; count: number }>();
  for (const { value, score } of sources) {
    if (seen.has(value) || chromeLabel.test(value) || !allowed(value, privacy)) continue;
    seen.add(value);
    const words = value.match(/\p{L}[\p{L}\p{M}\p{N}]+/gu) || [];
    for (const [index, word] of [...new Set(words)].entries()) {
      if (word.length < minimum || word.length > (limit < 0 ? 24 : Math.min(24, limit)) ||
          stop.test(word) || chromeLabel.test(word) || !allowed(word, privacy)) continue;
      const key = word.toLowerCase();
      const prev = terms.get(key);
      const weight = score - index + (word.length >= 4 ? 2 : 0);
      terms.set(key, { text: prev?.text || word, score: Math.max(prev?.score ?? -Infinity, weight), count: (prev?.count || 0) + 1 });
    }
  }
  // A common prefix present in every row won't narrow the list.
  const rank = ({ score, count }: { score: number; count: number }) =>
    score + (count < 2 ? 0 : count === seen.size ? -8 : 3);
  return [...terms.values()].sort((a, b) => rank(b) - rank(a)).slice(0,3).map(term=>term.text);
}

export async function observeProduct(page: Page, privacy: Privacy = {}, alternatives=false): Promise<ProductView> {
  const raw = await page.evaluate(snapshot, privacy.selectors || []);
  const safe = (s: string) => publicCopy(s, privacy, '') as string;
  const copy = (s: string, limit: number) => {
    if (/https?:\/\/|[\w-]{32,}/i.test(s)) return '';
    return Array.from(safe(s).replace(/\s+/g, ' ').trim()).slice(0, limit).join('');
  };
  const view: ProductView = {
    title: copy(raw.title, 100), heading: copy(raw.heading, 100), description: copy(raw.description, 210),
    lang: /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(raw.lang) ? raw.lang : '', candidates: [],
  };
  if (raw.blocked) return { ...view, blocked: raw.blocked };
  const url = (s: string) => isReadOnlyUrl(s) && new URL(s).origin === new URL(raw.url).origin && !!safe(s);
  const identities = new Set([view.title, view.heading].flatMap(s => s.toLowerCase().split(/\s+[|·–—-]\s+/)));
  const samples = raw.samples.filter(s => !identities.has(s.value.toLowerCase())).sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const extra: Opportunity[]=[];
  raw.rows.sort((a, b) => b.score - a.score);
  for (const { kind, target, label, score, href, signals, action, ...field } of raw.rows) {
    if (!safe(target) || !allowed(signals, privacy) || chromeLabel.test(label) || (action && !url(action))) continue;
    if (href && (!url(href) || identities.has(label.toLowerCase()) || junk.test(new URL(href).pathname))) continue;
    const entry: Opportunity = { kind, target, label: copy(label, 78), score };
    if (kind === 'search') {
      const [first,...others]=rankedTerms(samples,field,privacy);
      entry.term = first;
      if(alternatives) for(const term of others)
        extra.push({...entry,label:entry.label || term,term,score:score-5});
      if (!entry.term) continue;
      if (!entry.label) entry.label = entry.term;
    }
    if (!entry.label || !/\p{L}/u.test(entry.label)) continue;
    if (href) entry.href = href;
    const key = kind + ':' + (href || entry.term || target);
    if (seen.has(key)) continue;
    seen.add(key);
    view.candidates.push(entry);
  }
  for(const item of extra) {
    if(!view.candidates.some(c=>c.target===item.target && c.term===item.term)) view.candidates.push(item);
  }
  return view;
}
