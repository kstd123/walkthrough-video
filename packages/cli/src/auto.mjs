
// auto.mjs — P0: URL + one sentence -> storyboard -> recording -> video.
//
// Deterministic planner (no LLM): the sentence is split into clauses, each clause
// gets an intent (create / search / filter / open / complete / edit / export ...)
// and its nouns are matched against the visible labels, placeholders, aria-labels,
// ids and nearby labels of the live page. The planner rehearses the flow in a
// separate headless browser so it can see what each click opens (dialogs, new
// fields) and only writes steps whose selectors resolved. Destructive controls
// (delete, pay, log out ...) are never chosen. Clauses that cannot be matched
// confidently become caption-only steps marked "uncertain": true.
import { copy, detectLocale, literalPattern, quoted, resolveLocale } from './locale.ts';
import { publicCopy } from './privacy.mjs';
import { launchIsolated } from './browser.ts';
import path from 'node:path';
import { ensureServer, stopServer } from './serve.mjs';

import { assertTaskSafe, unsafeAction } from './safety.mjs';
export { DANGER } from './safety.mjs';

const CJK = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u;

const INTENTS = [
  ['delete', ['delete', 'remove', '删除', '移除', '削除', '消去', 'löschen', 'lösche', 'entferne', 'entfernen']],
  ['export', ['export', 'download', '导出', '下载', 'エクスポート', 'ダウンロード', 'exportiere', 'exportieren', 'herunterladen']],
  ['share', ['share', 'invite', '分享', '邀请', '共有', '招待', 'teilen', 'einladen']],
  ['search', ['search', 'find', 'look up', 'lookup', '搜索', '查找', '查询', '检索', '搜寻', '検索', '探す', '探して', 'suchen', 'suche', 'such', 'finde', 'finden']],
  ['complete', ['complete', 'check off', 'mark as done', 'mark done', 'finish', 'tick', '完成', '勾选', '标记完成', '打勾', '完了', 'erledigen', 'abschließen']],
  ['edit', ['edit', 'rename', 'modify', 'update', '编辑', '修改', '重命名', '更新', '編集', '変更', 'bearbeiten', 'bearbeite', 'umbenennen', 'ändern']],
  ['create', ['create', 'new', 'add', 'make', '新建', '创建', '添加', '新增', '增加', '建立', '作成', '追加', '新規', 'erstellen', 'erstell', 'erstelle', 'anlegen', 'hinzufügen', 'lege']],
  ['filter', ['filter', 'show', 'view', 'see', 'switch', 'go to', 'open', 'navigate', 'visit', '筛选', '查看', '打开', '切换', '进入', '显示', '開く', '開いて', '表示', '絞り込む', 'filtern', 'filtere', 'öffne', 'öffnen', 'anzeigen']],
  ['sort', ['sort', 'order by', '排序', '並べ替え', 'sortiere', 'sortieren']],
  ['save', ['save', 'submit', 'confirm', '保存', '提交', '确认', '確定', 'speichern', 'speichere']],
  ['scroll', ['scroll', '滚动', '下滑', 'スクロール', 'scrolle', 'scrollen']],
];

const CREATE_WORDS = ['new', 'create', 'add', '+', '新建', '创建', '添加', '新增', '追加', '新規', '作成', 'neu', 'erstellen', 'anlegen', 'hinzufügen'];
const SUBMIT_WORDS = ['create', 'save', 'add', 'submit', 'done', 'confirm', 'ok', 'apply', '创建', '保存', '添加', '提交', '确定', '确认', '作成', '確定', '追加', 'speichern', 'erstellen', 'anlegen', 'hinzufügen', 'fertig'];
const SEARCH_WORDS = ['search', 'find', '搜索', '查找', '查询', '检索', '検索', '探す', 'suche', 'finden'];
const CANCEL_WORDS = /cancel|close|back|取消|关闭|返回|キャンセル|戻る|閉じる|abbrechen|schließen|zurück/i;

const NOUNS = Object.create(null);
// Shared UI vocabulary only. Never infer an application-specific sequence.
for (const labels of [
  ['task', 'tasks', 'todo', 'to-do', '任务', '待办', 'タスク', 'aufgabe', 'aufgaben'],
  ['project', 'projects', '项目', 'プロジェクト', 'projekt', 'projekte'],
  ['report', 'reports', '报告', '报表', 'レポート', 'bericht', 'berichte'],
  ['today', '今天', '今日', 'heute'],
  ['done', 'completed', '已完成', '完成', '完了', 'erledigt'],
  ['settings', 'preferences', '设置', '設定', 'einstellungen'],
  ['all', '全部', '所有', 'すべて', 'alle'],
  ['note', 'notes', '笔记', '便签', 'メモ', 'notiz', 'notizen'],
  ['home', '首页', '主页', 'ホーム', 'startseite'],
  ['document', 'doc', '文档', 'ドキュメント', 'dokument'],
  ['dashboard', '仪表盘', '看板', '概览', 'ダッシュボード', 'übersicht'],
  ['calendar', '日历', 'カレンダー', 'kalender'],
]) for (const key of labels) NOUNS[key] = labels;

const GENERIC_NOUNS = new Set(['task', 'tasks', 'item', 'items', 'project', 'projects', 'thing', 'things', '任务', '待办', '项目', 'タスク', 'aufgabe', 'aufgaben', 'プロジェクト', 'projekt']);
const STOP = new Set(['a', 'an', 'the', 'how', 'to', 'show', 'demo', 'demonstrate', 'please', 'me', 'my', 'your',
  'in', 'on', 'of', 'for', 'with', 'and', 'then', 'it', 'this', 'that', 'is', 'are', 'can', 'you', 'we', 'i', 'only',
  '演示', '展示', '如何', '怎么', '怎样', '一下', '一个', '我们', 'ein', 'eine', 'einen', 'diese', 'das', 'der', 'die', 'sie', 'danach', 'nach', 'bitte', 'する', 'して', 'する方法', 'ください']);

const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/['’]s\b/g, '').replace(/\s+/g, ' ').trim();
const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');

export function splitClauses(task) {
  let t = String(task || '').trim();
  t = t.replace(/^(please\s+)?(show|demo|demonstrate|record|walk me through|explain)\s+(me\s+)?how\s+(to\s+)?/i, '');
  t = t.replace(/^(please\s+)?(demo|demonstrate|record|walk me through)\s+(me\s+)?/i, '');
  t = t.replace(/^(请)?(演示|展示|介绍|说明)?(一下)?(如何|怎么|怎样)?/, (m) => (CJK.test(m) ? '' : m));
  // Do not split a typed literal on punctuation or a word like “and”.
  const parts = [];
  const separators = /(?:,|，|、|;|；|。|\band then\b|\bthen\b|\band\b|\bund(?: dann)?\b|\bdann\b|然后|接着|之后|并且|并|再|その後|続いて|次に|そして|(?<=して)(?=それを|検索|追加|開く))/;
  const boundary = new RegExp(literalPattern.source + '|' + separators.source, 'giu');
  let at = 0;
  for (const match of t.matchAll(boundary)) {
    if (/^["“„「『‘']/.test(match[0])) continue;
    const part = t.slice(at, match.index).trim();
    if (part) parts.push(part);
    at = match.index + match[0].length;
  }
  if (t.slice(at).trim()) parts.push(t.slice(at).trim());
  return parts.length ? parts : [t];
}

export function detectIntent(clause) {
  const c = norm(clause.replace(literalPattern, ' '));
  let best = null;
  for (const [intent, words] of INTENTS) {
    for (const w of words) {
      let idx = -1;
      if (CJK.test(w)) idx = c.indexOf(w);
      else {
        const m = new RegExp('(^|[^a-z])' + w + '([^a-z]|$)').exec(c);
        idx = m ? m.index : -1;
      }
      if (idx >= 0 && (best === null || idx < best.idx || (idx === best.idx && w.length > best.len))) {
        best = { intent, idx, len: w.length };
      }
    }
  }
  return best ? best.intent : null;
}

function clauseNouns(clause, intent) {
  const c = norm(clause).replace(/["“”'‘’「」『』]/g, ' ');
  const intentWords = new Set(INTENTS.flatMap(([, ws]) => ws));
  const words = [];
  for (const m of c.matchAll(/[\p{Script=Latin}0-9][\p{Script=Latin}0-9+#.-]*/gu)) words.push(m[0]);
  let zh = c.replace(/[\p{Script=Latin}0-9+#.-]+/gu, ' ');
  for (const w of [...intentWords].filter((w) => CJK.test(w)).sort((a, b) => b.length - a.length)) zh = zh.split(w).join(' ');
  for (const p of zh.split(/[\s的了在把将一个如何怎么怎样为给到中里をがでにへは]+/)) if (p && CJK.test(p)) words.push(p);
  return words.filter((w) => !STOP.has(w) && !intentWords.has(w) && !intentWords.has(stem(w)));
}

function expandNoun(n) {
  const out = new Set([n, stem(n)]);
  for (const s of NOUNS[n] || NOUNS[stem(n)] || []) out.add(s);
  return [...out].filter(Boolean);
}

async function inventory(page) {
  return await page.evaluate(() => {
    const SEL = 'button, a[href], input, textarea, select, [role="button"], [role="tab"], [role="link"], [role="menuitem"], [role="checkbox"], [contenteditable="true"]';
    const els = [...document.querySelectorAll(SEL)];
    const sel = (el) => {
      if (el.id) return '#' + CSS.escape(el.id);
      for (const a of ['data-testid', 'data-test', 'data-demo', 'name', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v) return el.tagName.toLowerCase() + '[' + a + '="' + v.replace(/"/g, '\\"') + '"]';
      }
      const txt = (el.innerText || '').trim().replace(/\s+/g, ' ');
      if (txt && txt.length < 40 && (el.tagName === 'BUTTON' || el.tagName === 'A')) return el.tagName.toLowerCase() + ':has-text("' + txt.replace(/"/g, '\\"') + '")';
      const parts = [];
      let n = el;
      while (n && n.nodeType === 1 && parts.length < 5) {
        let p = n.tagName.toLowerCase();
        const sib = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
        if (sib.length > 1) p += ':nth-of-type(' + (sib.indexOf(n) + 1) + ')';
        parts.unshift(p);
        n = n.parentElement;
      }
      return parts.join(' > ');
    };
    const labelFor = (el) => {
      const out = [];
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) out.push(l.innerText); }
      const wrap = el.closest('label'); if (wrap) out.push(wrap.innerText);
      const prev = el.previousElementSibling; if (prev && prev.tagName === 'LABEL') out.push(prev.innerText);
      const lb = el.getAttribute('aria-labelledby');
      if (lb) for (const id of lb.split(/\s+/)) { const n = document.getElementById(id); if (n) out.push(n.innerText); }
      return out.join(' ').trim().replace(/\s+/g, ' ');
    };
    const seen = new Map();
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const visible = r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const tag = el.tagName.toLowerCase();
      const selector = sel(el);
      const nth = seen.get(selector) || 0;
      seen.set(selector, nth + 1);
      let overlay = !!el.closest('dialog[open], [role="dialog"], [aria-modal="true"]');
      if (!overlay) {
        let n = el.parentElement;
        while (n && n !== document.body) {
          const s = getComputedStyle(n);
          const nr = n.getBoundingClientRect();
          if (s.position === 'fixed' && nr.width > 100 && nr.height > 60) { overlay = true; break; }
          n = n.parentElement;
        }
      }
      const type = (el.getAttribute('type') || '').toLowerCase();
      return {
        selector, nth, tag, type, role: el.getAttribute('role') || '',
        text: (el.innerText || '').trim().replace(/\s+/g, ' '),
        destination: [el.getAttribute('href'), el.getAttribute('formaction'),
          el.type === 'submit' && el.form?.getAttribute('action'), el.getAttribute('data-testid'),
          el.getAttribute('data-test'), el.getAttribute('data-demo')].filter(Boolean).join(' '),
        value: tag === 'input' && ['submit', 'button'].includes(type) ? el.value : '',
        placeholder: el.getAttribute('placeholder') || '',
        aria: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || '',
        name: el.getAttribute('name') || '',
        id: el.id || '',
        label: labelFor(el),
        inNav: !!el.closest('nav, header, [role="navigation"], aside'),
        overlay,
        disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
        visible,
      };
    }).filter((e) => e.visible && !e.disabled);
  });
}

const isField = (e) => ((e.tag === 'input' && !['checkbox', 'radio', 'submit', 'button', 'hidden', 'file', 'range', 'color'].includes(e.type)) || e.tag === 'textarea' || e.role === 'textbox');
const isButton = (e) => e.tag === 'button' || e.role === 'button' || (e.tag === 'input' && ['submit', 'button'].includes(e.type)) || e.tag === 'a' || ['tab', 'link', 'menuitem'].includes(e.role) || e.type === 'checkbox' || e.role === 'checkbox';
const labelText = (e) => norm([e.text, e.value, e.aria, e.placeholder, e.title, e.label].filter(Boolean).join(' | '));
const allText = (e) => norm([labelText(e), e.name, e.id.replace(/[-_]/g, ' ')].join(' | '));
const isDanger = (e) => unsafeAction(labelText(e), e.name, e.id, e.destination);
const isSearchField = (e) => e.type === 'search' || hasWord(norm([e.placeholder, e.aria, e.name, e.id, e.label, e.title].join(' ')), SEARCH_WORDS);

function hasWord(hay, words) {
  return words.some((w) => hay.includes(w));
}

function nounScore(e, nouns) {
  const hay = allText(e);
  let s = 0;
  // generic object nouns ("task", "project") weigh less than specific ones ("today", "completed")
  for (const n of nouns) if (expandNoun(n).some((x) => hay.includes(x))) s += GENERIC_NOUNS.has(n) ? 0.5 : 2;
  return s;
}

function stepTarget(e) {
  return e.nth ? { target: e.selector, nth: e.nth } : { target: e.selector };
}

function cap(s) {
  s = String(s || '').replace(/^[+\s]+/, '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'One click';
}
function sentenceCase(s) {
  s = s.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export async function planFromTask({ url, task, serve, cwd, title, viewport, locale, privacy = {}, log = console.error, live = null, onStep = null }) {
  if (!url) throw new Error('--url required');
  if (!task) throw new Error('--task "<sentence>" required');
  if (live) assertTaskSafe(task);
  const vp = viewport || { width: 1440, height: 900 };
  // cwd is stored absolute so the storyboard can be rerun from any directory
  const stub = { url, serve: serve ? { command: String(serve), cwd: path.resolve(process.cwd(), cwd || '.') } : undefined };
  const server = live ? null : await ensureServer(stub, process.cwd(), log);
  const browser = live ? null : await launchIsolated();
  const lang = resolveLocale(locale, task);
  const word = copy[lang];
  const localInput = lang === detectLocale(task);
  const steps = [];
  const clauses = [];
  const notes = [];
  let pageTitle = '', h1 = '';
  try {
    const page = live || await browser.newPage({ viewport: vp });
    if (!live) await page.goto(url, { waitUntil: 'load' });
    if (!live) await page.waitForTimeout(700);
    pageTitle = await page.title();
    // A heading is optional. Waiting on a locator here can stall a whole
    // recording on a page that uses an app bar or only has an accessible name.
    if (!live) h1 = await page.evaluate(() => document.querySelector('h1')?.innerText || '');
    const productName = publicCopy(title || pageTitle, privacy, word.title) || word.title;

    const act = async (step) => {
      try {
        const target = () => (step.nth != null ? page.locator(step.target).nth(step.nth) : page.locator(step.target).first());
        if (step.action === 'click') await target().click({ timeout: 4000 });
        else if (step.action === 'hover') await target().hover({ timeout: 4000 });
        else if (step.action === 'type') {
          const loc = target();
          await loc.fill('');
          await loc.pressSequentially(String(step.text), { delay: 10 });
          if (step.enter) await loc.press('Enter');
        } else if (step.action === 'press') await page.keyboard.press(step.key);
        else if (step.action === 'scroll') await page.mouse.wheel(0, step.y || 500);
        await page.waitForTimeout(450);
        return true;
      } catch (err) {
        notes.push('Rehearsal failed for ' + JSON.stringify(step) + ': ' + String(err.message).split('\n')[0]);
        return false;
      }
    };
    const add = async (step, doIt = true) => {
      if (step.caption) step.caption = publicCopy(step.caption, privacy, word.select);
      steps.push(step);
      if (onStep) return onStep(step);
      if (doIt && ['click', 'type', 'press', 'hover', 'scroll'].includes(step.action)) {
        const ok = await act(step);
        if (!ok) { step.uncertain = true; step.note = 'Could not be rehearsed; check this selector.'; }
      }
    };

    const parts = splitClauses(task);
    let createdText = null;

    for (let ci = 0; ci < parts.length; ci++) {
      const clause = parts[ci];
      const intent = detectIntent(clause);
      const nouns = clauseNouns(clause, intent);
      const creatingTask = nouns.some(n => expandNoun(n).includes('task'));
      const info = { clause, intent: intent || 'unknown', nouns, status: 'matched', steps: [] };
      const before = steps.length;
      const inv = await inventory(page);
      const safeButtons = inv.filter((e) => isButton(e) && !isDanger(e));

      if (intent === 'delete') {
        info.status = 'skipped-danger';
        notes.push('Clause "' + clause + '" asks for a destructive action; it was not scripted.');
        steps.push({ action: 'caption', text: clause, uncertain: true, note: 'Destructive action skipped on purpose.' });
      } else if (intent === 'create') {
        const overlayOpen = inv.some((e) => e.overlay && isField(e));
        let opener = null;
        if (!overlayOpen) {
          const cands = safeButtons
            .map((e) => ({ e, s: (hasWord(labelText(e), CREATE_WORDS) ? 4 : 0) + nounScore(e, nouns) - (e.inNav ? 0.5 : 0) }))
            .filter((c) => c.s >= 4).sort((a, b) => b.s - a.s);
          if (live && cands.length > 1 && cands[0].s === cands[1].s)
            throw Error('Ambiguous create control. Review the storyboard.');
          opener = cands[0] ? cands[0].e : null;
        }
        if (opener) {
          await add({ action: 'click', ...stepTarget(opener), caption: creatingTask ? word.createTask : word.create });
        }
        const after = await inventory(page);
        const fields = after.filter((e) => isField(e) && !isDanger(e));
        const fresh = fields.filter((f) => f.overlay);
        const pool = fresh.length ? fresh : (opener || overlayOpen ? fields.filter((f) => !isSearchField(f)) : []);
        const named = pool.filter((f) => /title|name|标题|名称|subject|名前|タイトル|titel/.test(allText(f)));
        if (live && (named.length > 1 || (!named.length && pool.length > 1)))
          throw Error('Ambiguous input field. Review the storyboard.');
        const main = named[0] || pool[0];
        const q = quoted(clause);
        const text = q || (creatingTask ? word.task : word.example);
        if (main) {
          createdText = text;
          await add({ action: 'type', ...stepTarget(main), text, caption: word.enter });
          const now = await inventory(page);
          const candidates = now.filter((e) => isButton(e) && (!main.overlay || e.overlay) && !isDanger(e) && !CANCEL_WORDS.test(labelText(e)))
            .map((e) => ({ e, s: (hasWord(labelText(e), SUBMIT_WORDS) ? 3 : 0) + (e.overlay ? 1.5 : 0) + (e.type === 'submit' ? 1 : 0) + nounScore(e, nouns) * 0.5 }))
            .filter((c) => c.s >= 3).sort((a, b) => b.s - a.s);
          const [submit, second] = candidates;
          if (live && second && second.s === submit.s)
            throw Error('Ambiguous submit control. Review the storyboard.');
          if (submit) await add({ action: 'click', ...stepTarget(submit.e), ...(live ? { resultText: text, freshResult: true } : {}), caption: word.saved });
          else {
            if (live || now.some((e) => isButton(e) && isDanger(e)))
              throw Error('No unambiguous submit button. Will not submit with Enter.');
            await add({ action: 'press', key: 'Enter' });
            notes.push('No submit button found after typing; pressed Enter instead. Review.');
          }
          if (!live) await page.waitForTimeout(300);
          const still = (await inventory(page)).some((e) => e.overlay && isField(e));
          if (still && !live) await page.keyboard.press('Escape').catch(() => {});
          if (!opener && !fresh.length) info.status = 'partial';
        } else {
          info.status = opener ? 'partial' : 'uncertain';
          if (!opener) steps.push({ action: 'caption', text: clause, uncertain: true, note: 'No create/new control or input field matched.' });
        }
      } else if (intent === 'search') {
        const fields = inv.filter((e) => isField(e) && !isDanger(e));
        const ranked = fields.map((e) => ({ e, s: (isSearchField(e) ? 4 : 0) })).sort((a, b) => b.s - a.s);
        const field = ranked[0];
        if (live && field?.s && ranked[1]?.s === field.s)
          throw Error('Ambiguous search field. Review the storyboard.');
        const literal = quoted(clause);
        let query = literal;
        if (!query) {
          const m = /(?:search(?:\s+for)?|find|look\s+up|搜索|查找|查询|检索|such(?:en|e)?|finde[n]?)\s*(.*)$/i.exec(clause);
          const ja = /^(.*?)を(?:検索|探す|探して)/u.exec(clause);
          query = ja?.[1] || (m ? m[1].replace(/^(for|about|nach)\s+/i, '').trim() : '');
        }
        if (!literal) query = query.replace(/[?？!！.。]$/, '').trim();
        if (!literal && (!query || /^(it|this|that|them|它|这个|それ|これ|sie|ihn|es|danach)$/i.test(query))) {
          query = createdText || nouns[0];
          if (!query) throw Error('Provide a search phrase in quotes.');
        }
        // Refer back to the exact item actually created. A toolbar button
        // containing the same words is not evidence that a filter succeeded.
        const expected = live
          ? { searchText: query, ...(createdText && query === createdText ? { resultText: createdText } : {}) }
          : {};
        if (field && (field.s >= 4 || fields.length === 1)) {
          await add({ action: 'type', ...stepTarget(field.e), text: query, clear: true, ...expected, caption: word.find });
          await add({ action: 'wait', ms: 900 }, false);
        } else {
          const buttons = safeButtons.filter((e) => hasWord(labelText(e), SEARCH_WORDS));
          if (live && buttons.length > 1) throw Error('Ambiguous search control. Review the storyboard.');
          const btn = buttons[0];
          if (btn) {
            await add({ action: 'click', ...stepTarget(btn) });
            const opened = (await inventory(page)).filter((e) => isField(e) && !isDanger(e) && isSearchField(e));
            if (live && opened.length !== 1) throw Error('No unambiguous search field.');
            const f2 = opened[0];
            if (f2) await add({ action: 'type', ...stepTarget(f2), text: query, ...expected, caption: word.find });
            else info.status = 'partial';
          } else {
            info.status = 'uncertain';
            steps.push({ action: 'caption', text: clause, uncertain: true, note: 'No search field found.' });
          }
        }
      } else if (intent === 'scroll') {
        await add({ action: 'scroll', y: 600, caption: localInput ? clause : word.scroll });
      } else {
        const intentWords = (INTENTS.find(([k]) => k === intent) || [null, []])[1];
        let pool = inv.filter((e) => !isDanger(e) && isButton(e));
        if (intent === 'complete') {
          pool = inv.filter((e) => !isDanger(e) && (e.role === 'checkbox' || e.type === 'checkbox' || /complete|done|check|完成/.test(allText(e))) && !e.inNav);
        }
        const scored = pool.map((e) => {
          let s = nounScore(e, nouns) * 1.5;
          if (intent && intent !== 'filter' && hasWord(labelText(e), intentWords)) s += 3;
          if (intent === 'filter' && e.inNav && nounScore(e, nouns) > 0) s += 1;
          return { e, s };
        }).filter((c) => c.s >= 2).sort((a, b) => b.s - a.s);
        const pick = scored[0];
        if (pick && (scored.length === 1 || pick.s > scored[1].s || (!live && pick.s >= 3))) {
          const e = pick.e;
          const label = e.text || e.aria || e.label || clause;
          await add({ action: 'click', ...stepTarget(e), caption: lang === 'en' ? cap(label) : word.select, confidence: Math.min(1, +(pick.s / 5).toFixed(2)) });
        } else {
          info.status = 'uncertain';
          steps.push({ action: 'caption', text: clause, uncertain: true, note: 'No element matched this clause confidently; edit or remove this step.' });
        }
      }
      if (live && (info.status !== 'matched' || steps.slice(before).some(s=>s.uncertain)))
        throw Error('Could not verify task clause ' + (ci+1) + '. Inspect the demo and adjust the storyboard.');
      info.steps = steps.slice(before).map((_, k) => before + k);
      clauses.push(info);
      log((live ? '[auto] ' : '[auto] clause "' + clause + '" -> ') + (intent || 'unknown') + ' (' + info.status + ')');
    }

    const hook = !localInput ? word.title : lang === 'zh-CN'
      ? String(task).replace(/^(请)?(演示|展示|介绍|说明)?(一下)?(如何|怎么|怎样)?/, '')
      : sentenceCase(String(task).replace(/^(please\s+)?(show|demo|demonstrate)\s+(me\s+)?(how\s+(to\s+)?)?/i, ''));
    steps.unshift({ action: 'wait', ms: 1400 });
    const heading = publicCopy(h1, privacy, productName).trim().slice(0, 60);
    steps.unshift({ action: 'caption', text: publicCopy(hook.length <= 60 ? hook : heading || productName, privacy, word.title) });
    for (const c of clauses) c.steps = c.steps.map((k) => k + 2);
    steps.push({ action: 'wait', ms: 1000 });

    const uncertain = steps.map((s, i) => (s.uncertain ? i : -1)).filter((i) => i >= 0);
    return {
      title: productName,
      lang,
      tagline: '',
      url,
      ...(stub.serve ? { serve: stub.serve } : {}),
      viewport: vp,
      outro: { headline: productName, cta: '' },
      steps,
      auto: {
        task,
        planner: live ? 'live-v2' : 'deterministic-v1',
        clauses,
        uncertainSteps: uncertain,
        notes,
        rerun: 'After the UI changes, run: walkthrough run <this storyboard> --out <dir>. Selectors are resolved again at record time.',
      },
    };
  } finally {
    await browser?.close().catch(() => {});
    stopServer(server);
  }
}
