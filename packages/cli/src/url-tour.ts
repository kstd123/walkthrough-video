import type { Page } from 'playwright-core';
import { sessionBrowser } from './browser.ts';
import { type Options, wait } from './common.ts';
import {shortlist} from './production.ts';
import { type Locale, copy, locales } from './locale.ts';
import { observeProduct, type ProductView, type Opportunity } from './discovery.ts';
import { guardUrlContext, assertOpportunity, validateEntryUrl, waitForGuardedPage, blockedRequests } from './url-guard.ts';
import { captureView, verifyOutcome } from './url-outcome.ts';
import { publicCopy } from './privacy.mjs';

type Beat = { action: Opportunity; proof: string; result: string };
type Job = {
  product: Omit<ProductView, 'candidates' | 'blocked'>;
  candidates: Pick<Opportunity, 'kind' | 'label' | 'term'>[];
  skipped: Opportunity['kind'][];
  steps: { kind: string; label: string; term?: string; proof: string; result: string }[];
  verified: boolean;
  status: 'observed' | 'blocked' | 'rehearsed' | 'verified';
  alternatives: {kind: string; reason: string}[];
  reason?: string;
  blockedMethods?: number;
  proposed?: { kind: string; caption: string; evidence: string };
};

const short = (value: string, n: number) => {
  const chars = Array.from(value.replace(/[\u200b-\u200f\ufeff]/g, '').trim().replace(/\s+/g, ' '));
  return chars.length > n ? chars.slice(0, n - 1).join('').trimEnd() + '…' : chars.join('');
};
function skip(job: Job, action: Opportunity, error: unknown) {
  const message = error instanceof Error ? error.message : '';
  // Do not persist the raw browser error, which can include DOM content or URLs.
  const reason = message.startsWith('No stable') ? 'no-visible-result'
    : message.includes('changed') ? 'changed-or-unsafe'
    : /timed out|timeout/i.test(message) ? 'timeout'
    : message.includes('scrolling range') ? 'out-of-range' : 'unavailable';
  job.skipped.push(action.kind);
  job.alternatives.push({ kind: action.kind, reason });
}

function caption(locale: Locale, action: Opportunity) {
  const label = short(action.term || action.label, 37);
  return {
    en: { search: 'Search for “' + label + '”', link: 'Open ' + label, tab: 'Switch to ' + label,
      detail: 'Expand “' + label + '”', section: label },
    'zh-CN': { search: '搜索「' + label + '」', link: '打开「' + label + '」', tab: '切换到「' + label + '」',
      detail: '展开「' + label + '」', section: label },
    ja: { search: '「' + label + '」を検索', link: '「' + label + '」を開く', tab: '「' + label + '」に切り替え',
      detail: '「' + label + '」を展開', section: label },
    de: { search: 'Nach „' + label + '“ suchen', link: '„' + label + '“ öffnen', tab: 'Zu „' + label + '“ wechseln',
      detail: '„' + label + '“ aufklappen', section: label },
  }[locale][action.kind];
}

export function outcomeCaption(lang: Locale, action: Opportunity, label: string) {
  const simple = short(label, 42);
  const name = short(action.label, 34);
  if (action.kind === 'search') return {
    en: 'Matching result · ', 'zh-CN': '匹配结果 · ', ja: '検索結果 · ', de: 'Treffer · ',
  }[lang] + simple;
  if (action.kind === 'tab' || action.kind === 'detail') {
    if (label.length <= 42 && label !== action.label) return simple;
    return { en: 'Inside ' + name, 'zh-CN': '查看「' + name + '」的内容',
      ja: '「' + name + '」の内容', de: 'Inhalt von „' + name + '“' }[lang];
  }
  if (action.kind === 'section') return '';
  return simple;
}

export function urlOptions(opts: Options) {
  if (!opts.url || typeof opts.url !== 'string' || opts._.length !== 1 || opts.serve || opts.cwd ||
      opts.mode === 'native' || process.env.WV_LOCAL_ORIGIN)
    throw Error('Give one public URL or running loopback preview. URL discovery uses standard mode without a server command.');
  opts.url = validateEntryUrl(opts.url);
  opts.mode = 'standard';
  opts.sfx ??= !opts['no-sfx'];
  opts.fps ??= '30';
  opts.template ??= 'gradient-launch';
}

// A hydrated search field can replace the server-rendered field and its
// surrounding list. Sample the baseline after startup, in both contexts.
async function readyForObservation(page:Page) {
  await page.waitForLoadState('networkidle',{timeout:4000}).catch(()=>{});
  await wait(600);
}
export async function openProduct(page: Page, url: string) {
  await guardUrlContext(page.context(), url);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await waitForGuardedPage(page);
    await page.waitForLoadState('load', { timeout: 4500 }).catch(() => {});
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1200))]));
    await readyForObservation(page);
  } catch {
    throw Error('Could not load the page within the read-only policy. Check the URL, connectivity and redirects.');
  }
}

// Prefer visible interaction, then same-site reading, then a named section.
// The next beat must continue the previous one, not just click the next menu item.
function continuations(view: ProductView, last: Opportunity) {
  const list = view.candidates.filter(c => c.label !== last.label && c.target !== last.target);
  if (last.kind === 'search') {
    const needle = last.term!.toLowerCase();
    return list.filter(c => ['link', 'detail'].includes(c.kind) && c.label.toLowerCase().includes(needle));
  }
  if (last.kind === 'link') {
    return list.filter(c => ['detail', 'tab', 'section'].includes(c.kind));
  }
  if (last.kind === 'section') return list.filter(c => c.kind === 'section');
  return list.filter(c => c.kind === last.kind);
}

export async function sectionDistance(page: Page, action: Opportunity) {
  const distance = await page.locator(action.target).evaluate(el => {
    const b = el.getBoundingClientRect();
    return Math.min(document.documentElement.scrollHeight - scrollY - innerHeight,
      b.y + b.height / 2 - innerHeight * 0.35);
  }, undefined, { timeout: 1500 });
  if (distance < 90 || distance > 3800) throw Error('No useful section in scrolling range.');
  return Math.round(distance);
}

// Bind each take to the same observed control. Freshly rendered IDs can
// change, but an ambiguous or renamed target cannot inherit a previous pass.
export async function bindOpportunity(page: Page, expected: Opportunity, privacy?: Options) {
  const view = await observeProduct(page, privacy, expected.kind==='search');
  const matches = view.candidates.filter(o => o.kind === expected.kind && o.label === expected.label &&
    o.href === expected.href && o.term === expected.term);
  const action = matches.find(o => o.target === expected.target) || (matches.length === 1 ? matches[0] : undefined);
  if (!action || view.blocked) throw Error('The page changed since discovery. No matching safe control.');
  await assertOpportunity(page, action);
  return action;
}

export async function confirmProduct(page: Page, privacy?: Options) {
  await waitForGuardedPage(page);
  const view = await observeProduct(page, privacy);
  if (view.blocked) throw Error(view.blocked);
  return view;
}

// Leave room for a newly opened panel below the control. Rehearsal and
// recording must observe the same visible region before measuring a change.
export async function positionControl(page: Page, a: Opportunity, smooth: boolean) {
  if (a.kind === 'section') return;
  const moved = await page.locator(a.target).evaluate((el, smooth) => {
    const rect = el.getBoundingClientRect();
    if (rect.y > 3.5 * innerHeight) throw Error('Control is too far from the current view.');
    if (rect.top >= 0 && rect.bottom <= innerHeight * (el.matches('summary,[role=tab]') ? 0.65 : 1)) return false;
    el.scrollIntoView({block: 'center', behavior: smooth ? 'smooth' : 'instant'});
    return true;
  }, smooth, { timeout: 1600 });
  if (moved && smooth) await wait(900);
}

export async function exactInput(page:Page,a:Opportunity) {
  // Return only a boolean. Never serialize the live field value.
  return page.locator(a.target).evaluate((el,term)=>el instanceof HTMLInputElement && el.value===term,
    a.term,{timeout:1200}).catch(()=>false);
}

async function tryBeat(page: Page, a: Opportunity, privacy?: Options) {
  await assertOpportunity(page, a);
  const loc = page.locator(a.target);
  if (a.kind !== 'section') {
    await positionControl(page, a, false);
    await loc.hover({ timeout: 1700 });
    await assertOpportunity(page, a);
  }
  const before = await captureView(page, privacy);
  if (a.kind === 'section') {
    const y = await sectionDistance(page, a);
    await page.evaluate(top => window.scrollBy({top, behavior: 'instant'}), y);
  } else if (a.kind === 'search') {
    await loc.click({ timeout: 1600 });
    await assertOpportunity(page, a);
    await loc.pressSequentially(a.term!, { delay: 110, timeout: 6500 });
  } else {
    await loc.click({ timeout: 6000 });
  }
  const outcome = await verifyOutcome(page, before, a, a.kind === 'link' ? 5000 : 2400);
  if(a.kind==='search' && !await exactInput(page,a)) throw Error('Search input changed during rehearsal.');
  const next = await confirmProduct(page, privacy);
  return { next, beat: { action: a, result: outcome.label, proof: outcome.proof } };
}

// Translate only editorial templates. Quoted UI terms and observed labels
// remain verbatim. Derive the result captions from replay, never rehearsal.
export function tourCopy(board: Options) {
  return Object.fromEntries(locales.map(lang=>{
    const pairs: [string,string][] = [[board.title,board.title]];
    for (const [i,step] of board.steps.entries()) {
      if (!step.opportunity) continue;
      const a=step.opportunity;
      pairs.push([step.caption,caption(lang,a)]);
      if (step.confirmed && board.steps[i+1]?.caption)
        pairs.push([board.steps[i+1].caption,outcomeCaption(lang,a,step.confirmed.result)]);
    }
    return [lang,Object.fromEntries(pairs)];
  }));
}

function makeBoard(input: Options, job: Job, beats: Beat[], opts: Options) {
  const lang: Locale = opts.locale;
  const p = job.product;
  const parts = p.title.split(/\s+[|·–—-]\s+/).filter(Boolean);
  const identity = parts.length > 2 && p.heading && p.heading.length < 48
    ? p.heading : parts.find(s => s !== p.heading && s.length < 32) || p.heading || parts[0];
  const title = short(publicCopy(opts.title, input.privacy, '') || identity || copy[lang].title, 50);
  const first = beats[0].action;
  const tagline = short(publicCopy(opts.tagline, input.privacy, '') || caption(lang, first), 64);
  const hook = publicCopy(opts.hook, input.privacy, '') || (!opts.production && p.heading.length <= 42 && p.heading !== title ? p.heading : '');
  const steps: Options[] = [{ action: 'wait', ms: 1550, caption: hook }];
  for (const { action, proof, result } of beats) {
    const scroll = action.kind === 'section';
    const type = action.kind === 'search';
    steps.push({
      action: scroll ? 'scroll' : type ? 'type' : 'click',
      ...(scroll ? { durationMs: 1300 } : { target: action.target }),
      ...(type ? { text: action.term, delay: 110 } : {}),
      caption: caption(lang, action),
      opportunity: action, expectedProof: proof, observed: result, afterMs: 200,
    });
    steps.push({ action: 'wait', ms: 2400, caption: outcomeCaption(lang, action, result), zoomOut: true });
  }
  return { ...input, auto: true, urlTour: true, lang, title, tagline, steps, endHoldMs: 820,
    outro: { headline: title, cta: '' } };
}

export async function prepareTour(input: Options, opts: Options, layout: {viewport: {width: number; height: number}; zoom:number},
  report: (job: Job) => void) {
  const { viewport, zoom } = layout;
  const browser = await sessionBrowser({ headless: true,
    args: ['--hide-scrollbars', '--force-device-scale-factor=' + 2 * zoom] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 * zoom,
    acceptDownloads: false, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    await openProduct(page, input.url);
    const landedUrl = page.url();
    const view = await observeProduct(page, input.privacy, opts.production);
    const { candidates: observed, blocked, ...product } = view;
    const candidates=shortlist(observed,opts.focus);
    const job: Job = { product, candidates: candidates.slice(0, 12).map(({kind, label, term}) => ({kind, label, term})),
      verified: false, steps: [], skipped: [], alternatives: [], status: 'observed' };
    const refuse = (reason: string): never => {
      report({ ...job, status: 'blocked', reason });
      throw Error(reason);
    };
    if (blocked) return refuse(blocked);
    if (!candidates.length && opts.focus) return refuse('No safe visible control matches the requested focus.');
    if (!candidates.length) return refuse('No safe, visible product controls or sections. Use a public demo or a reviewed storyboard.');
    const first = candidates[0];
    if (opts.production && opts.autoStyle) {
      opts.template = first.kind === 'search' ? 'gradient-launch'
        : first.kind === 'section' || first.kind === 'detail' ? 'editorial-warm' : 'keynote-minimal';
    }
    const evidence = { search: 'A matching result or a narrower list', tab: 'New content in the selected panel',
      link: 'New visible content at the same-site destination', detail: 'New text inside an open disclosure',
      section: 'The named heading moves into reading position' };
    job.proposed = { kind: first.kind, caption: caption(opts.locale, first), evidence: evidence[first.kind] };
    report(job);
    if (opts['plan-only']) return;
    const beats: Beat[] = [];
    // Try distinct entry points on a clean document. Never retry a failed
    // submission. If a follow-up fails, keep just the verified first beat.
    const started = Date.now();
    const queue = candidates.slice(0, 4);
    // Keep at most two alternative observed terms for the same safe field.
    // Never repeat a failed query or change a requested focus.
    if(opts.production && first.kind==='search') {
      for(const item of candidates.filter(c=>c.target===first.target && c.kind==='search').slice(1,3)) {
        if (!queue.includes(item)) queue.push(item);
      }
    }
    const section = candidates.find(c => c.kind === 'section');
    if (section && !queue.includes(section)) queue.push(section);
    for (const candidate of queue) {
      if (page.isClosed() || Date.now() - started > 38000) break;
      if (job.skipped.length) {
        await page.goto(landedUrl, {waitUntil:'domcontentloaded',timeout:15000});
        await waitForGuardedPage(page);
        await readyForObservation(page);
      }
      try {
        const a = await bindOpportunity(page, candidate, input.privacy);
        const { beat, next } = await tryBeat(page, a, input.privacy);
        beats.push(beat);
        const related = continuations(next, a);
        // A newly inactive tab is often the starting view. Prefer a new one.
        const follow = a.kind === 'tab'
          ? related.find(c => candidates.some(t => t.kind === 'tab' && t.label === c.label))
          : related[0];
        if (follow) {
          try { beats.push((await tryBeat(page, follow, input.privacy)).beat); }
          catch (error) { skip(job, follow, error); }
        }
        break;
      } catch (error) {
        skip(job, candidate, error);
      }
    }
    job.blockedMethods = blockedRequests(page);
    if (!beats.length) return refuse('No stable, visible outcome for the safe actions. No video was recorded.' +
      (job.blockedMethods ? ' The page also requested methods other than GET or HEAD, which were blocked.' : ''));
    job.status = 'rehearsed';
    job.steps = beats.map(({ action: {kind, label, term}, proof, result }) => ({kind, label, term, proof, result}));
    report(job);
    return { job, board: makeBoard(input, job, beats, opts) };
  } finally {
    await context.close().catch(() => {});
  }
}
