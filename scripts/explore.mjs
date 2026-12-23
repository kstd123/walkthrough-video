#!/usr/bin/env node
// explore.mjs — open the app, inventory interactive elements, and propose a
// storyboard draft. The agent should review, reorder and rewrite captions.
import { chromium } from 'playwright';
import { ensureServer, stopServer } from './record.mjs';

const DANGER = /delete|remove|log ?out|sign ?out|unsubscribe|pay|buy|purchase|checkout|cancel subscription|删除|退出|登出|支付|购买/i;
const PRIMARY = /new|create|add|start|get started|try|generate|search|新建|创建|添加|开始|搜索/i;

async function inventory(page) {
  return await page.evaluate(() => {
    const els = [...document.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [role="tab"], [role="link"]')];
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
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const visible = r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0 && r.bottom > 0 && r.top < innerHeight;
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      return {
        selector: sel(el), tag, type, role: el.getAttribute('role') || '',
        text: (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 60),
        placeholder: el.getAttribute('placeholder') || '',
        inNav: !!el.closest('nav, header, [role="navigation"], aside'),
        visible, box: { x: r.x, y: r.y, w: r.width, h: r.height },
      };
    }).filter((e) => e.visible);
  });
}

export async function explore(opts) {
  const url = opts.url;
  if (!url) throw new Error('--url required');
  const sbStub = { url, serve: opts.serve ? { command: String(opts.serve), cwd: opts.cwd || '.' } : undefined };
  const server = await ensureServer(sbStub, process.cwd());
  const browser = await chromium.launch(process.env.PLAYWRIGHT_BROWSERS_PATH==='0'?{channel:'chromium'}:{});
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const pageTitle = await page.title();
    const h1 = await page.locator('h1').first().innerText().catch(() => '');
    const home = await inventory(page);
    const steps = [];
    const notes = [];
    const title = opts.title ? String(opts.title) : (pageTitle || 'Product demo');
    steps.push({ action: 'caption', text: h1 ? h1.trim().slice(0, 60) : 'Meet ' + title });
    steps.push({ action: 'wait', ms: 1400 });

    const inputs = home.filter((e) => (e.tag === 'input' && !['checkbox', 'radio', 'submit', 'button', 'hidden'].includes(e.type)) || e.tag === 'textarea');
    const buttons = home.filter((e) => (e.tag === 'button' || e.role === 'button') && !DANGER.test(e.text));
    const navItems = home.filter((e) => e.inNav && (e.tag === 'a' || e.tag === 'button' || e.role === 'tab') && !DANGER.test(e.text));
    const primary = buttons.find((b) => PRIMARY.test(b.text) && !b.inNav);

    if (primary) {
      steps.push({ action: 'click', target: primary.selector, caption: primary.text + ' — in one click' });
      await page.locator(primary.selector).first().click().catch(() => {});
      await page.waitForTimeout(700);
      const after = await inventory(page);
      const before = new Set(home.map((e) => e.selector + '|' + e.text));
      const fresh = after.filter((e) => !before.has(e.selector + '|' + e.text));
      const freshInputs = fresh.filter((e) => (e.tag === 'input' && !['checkbox', 'radio', 'submit', 'hidden'].includes(e.type)) || e.tag === 'textarea');
      for (const inp of freshInputs.slice(0, 2)) {
        steps.push({ action: 'type', target: inp.selector, text: sampleFor(inp), caption: 'Just type it in' });
      }
      const submit = fresh.find((e) => (e.tag === 'button' || e.type === 'submit') && /create|save|add|submit|done|confirm|创建|保存|提交/i.test(e.text) && !DANGER.test(e.text));
      if (submit) steps.push({ action: 'click', target: submit.selector, caption: 'Done in seconds' });
      else if (fresh.length) notes.push('A panel opened after "' + primary.text + '" but no obvious submit button was found; review.');
      steps.push({ action: 'wait', ms: 900 });
    } else if (inputs.length) {
      const inp = inputs[0];
      steps.push({ action: 'type', target: inp.selector, text: sampleFor(inp), caption: 'Start by typing' });
      if (inp.type === 'search' || /search/i.test(inp.placeholder)) steps.push({ action: 'wait', ms: 900 });
    }

    const navCandidates = navItems.filter((n) => !primary || n.selector !== primary.selector).slice(0, 2);
    if (navCandidates.length) {
      steps.push({ action: 'scene', title: 'Find your way', subtitle: 'Navigation that stays out of the way' });
      for (const n of navCandidates) steps.push({ action: 'click', target: n.selector, caption: n.text ? 'Jump to ' + n.text : 'Switch views' });
    }
    const search = inputs.find((i) => i.type === 'search' || /search|搜索/i.test(i.placeholder));
    if (search && !(steps.some((s) => s.target === search.selector))) {
      steps.push({ action: 'type', target: search.selector, text: 'a', caption: 'Find anything instantly' });
      steps.push({ action: 'wait', ms: 1000 });
    }
    steps.push({ action: 'wait', ms: 800 });

    return {
      title, tagline: '', url,
      ...(sbStub.serve ? { serve: sbStub.serve } : {}),
      viewport: { width: 1440, height: 900 },
      outro: { headline: title, cta: '' },
      steps,
      _review: {
        note: 'Auto-generated draft. Review selectors, rewrite captions as benefits, remove _review before publishing.',
        notes,
        inventory: home.map((e) => ({ selector: e.selector, tag: e.tag, text: e.text, inNav: e.inNav })),
      },
    };
  } finally {
    await browser.close().catch(() => {});
    stopServer(server);
  }
}

function sampleFor(inp) {
  const p = (inp.placeholder || inp.text || '').toLowerCase();
  if (/search|搜索/.test(p) || inp.type === 'search') return 'launch';
  if (/mail/.test(p) || inp.type === 'email') return 'alex@example.com';
  return 'Record the launch demo';
}
