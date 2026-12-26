// privacy.mjs — DOM-based detection of sensitive text for auto-blur.
// Runs inside the page (page.evaluate) and returns bounding boxes, in the same
// coordinate space as Playwright boundingBox(), of emails, phone numbers,
// API-key-like strings and obvious usernames / handles. Only boxes are recorded;
// the matched text itself is never written to the timeline.

// Extra rules enable scanning even when the original storyboard opted out.
// A malformed rule file must not silently weaken the privacy configuration.
export function mergePrivacy(current, extra) {
  const base = current == null || typeof current === 'boolean' ? {} : current;
  const fields = ['selectors', 'usernames'];
  for (const rules of [base, extra]) {
    if (!rules || typeof rules !== 'object' || Array.isArray(rules))
      throw Error('Expected a privacy rules object');
    for (const field of fields) {
      if (!(field in rules)) continue;
      if (!Array.isArray(rules[field]) || rules[field].some((s) => typeof s !== 'string' || !s.trim()))
        throw Error('Expected a list of non-empty strings for privacy.' + field);
    }
  }
  const merged = { ...base, ...extra };
  for (const field of fields)
    merged[field] = [...new Set([...(base[field] || []), ...(extra[field] || [])])];
  return merged;
}

/** Browser-side scanner. opts: { usernames: string[], selectors: string[], detectUsernames: bool } */
export function scanPrivacyInPage(opts = {}, probe = undefined) {
  const out = [];
  const patterns = [
    ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
    ['api-key', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}\b|\b(?:sk|pk)-[A-Za-z0-9_-]{16,}\b|\bAKIA[0-9A-Z]{16}\b|\bASIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}\b|\bAIza[0-9A-Za-z_-]{30,}\b|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b|\b(?:sk|pk)_(?:live|test)_\u2022+/g],
    ['api-key', /\b(?:api[_ -]?key|secret(?:[_ -]?key)?|access[_ -]?token|token)\b\s*[:=]\s*["']?([A-Za-z0-9_\-./+=]{12,})/gi, 1],
    ['phone', /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,4}(?:[\s.-]\d{2,4})?|\+\d{7,15}\b|\b1\d{10}\b/g],
    ['username', /(^|[^\w@./])(@[A-Za-z][A-Za-z0-9_.]{2,29})\b/g, 2],
  ];
  const visible = (el) => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false;
    }
    return true;
  };
  const pushRect = (r, kind, group) => {
    if (!r || r.width < 2 || r.height < 2) return;
    if (r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) return;
    out.push({ x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), kind, group });
  };
  let gid = 0;
  const rangeRects = (node, s, e, kind) => {
    try {
      const rg = document.createRange();
      rg.setStart(node, s); rg.setEnd(node, e);
      const g = ++gid;
      for (const r of rg.getClientRects()) pushRect(r, kind, g);
    } catch {}
  };
  const digits = (s) => (s.match(/\d/g) || []).length;
  const scanString = (text, emit) => {
    if (!text) return;
    const taken = [];
    const overlaps = (a, b) => taken.some(([x, y]) => a < y && b > x);
    for (const [kind, re, grp] of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        let s = m.index, e = m.index + m[0].length;
        if (grp != null && m[grp] != null) { s = m.index + m[0].lastIndexOf(m[grp]); e = s + m[grp].length; }
        if (kind === 'phone') {
          const d = digits(m[0]);
          if (d < 8 || d > 15) continue;
          if (/^\d{4}[.-]\d{2}[.-]\d{2}$/.test(m[0].trim())) continue; // dates
        }
        if (overlaps(s, e)) continue;
        taken.push([s, e]);
        emit(s, e, kind);
      }
    }
    for (const u of opts.usernames || []) {
      if (!u) continue;
      let i = 0;
      while ((i = text.indexOf(u, i)) !== -1) {
        const before = text[i - 1] || ' ', after = text[i + u.length] || ' ';
        if (!/\w/.test(before) && !/\w/.test(after) && !overlaps(i, i + u.length)) { taken.push([i, i + u.length]); emit(i, i + u.length, 'username'); }
        i += u.length;
      }
    }
  };

  // The Node-side editorial check must use the exact same rules as the
  // browser, without sending a task or any additional strings to the page.
  if (probe) {
    scanString(probe.value, probe.found);
    return out;
  }
  const vw = innerWidth, vh = innerHeight;

  // 1) text nodes
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const text = n.nodeValue;
    if (!text || !/\S/.test(text)) continue;
    const p = n.parentElement;
    if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName)) continue;
    if (!visible(p)) continue;
    scanString(text, (s, e, kind) => rangeRects(n, s, e, kind));
  }
  // 2) form fields (values are not text nodes)
  for (const el of document.querySelectorAll('input, textarea')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (['hidden', 'checkbox', 'radio', 'submit', 'button', 'file', 'range', 'color'].includes(type)) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (type === 'password' && el.value) { pushRect(r, 'password', ++gid); continue; }
    let hit = false;
    scanString(el.value || '', () => { hit = true; });
    if (!hit && (type === 'email' || type === 'tel') && el.value) hit = true;
    if (hit) pushRect(r, type === 'email' ? 'email' : type === 'tel' ? 'phone' : 'field', ++gid);
  }
  // 3) explicit private markers
  const sels = ['[data-private]', '[data-sensitive]', '.private', ...(opts.selectors || [])];
  for (const sel of sels) {
    let els = [];
    try { els = document.querySelectorAll(sel); } catch { continue; }
    for (const el of els) { if (visible(el)) pushRect(el.getBoundingClientRect(), 'marked', ++gid); }
  }
  return out;
}

// Protect automatically derived titles and captions before synthesis, offline
// playback or export. Never change the actual input to a product interaction.
export function publicCopy(value, opts, fallback) {
  if (!value) return value;
  let sensitive = false;
  scanPrivacyInPage(opts || {}, { value: String(value), found: () => { sensitive = true; } });
  return sensitive ? fallback : value;
}

/** Start periodic sampling. Returns a controller with stop(). */
export function startPrivacySampler(page, timeline, T, opts = {}, intervalMs = 120) {
  const samples = [];
  timeline.privacy = { enabled: true, samples, intervalMs };
  let busy = false, stopped = false;
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const t = +T().toFixed(3);
      const boxes = await page.evaluate(scanPrivacyInPage, opts);
      samples.push({ t, boxes });
    } catch {}
    busy = false;
  };
  const timer = setInterval(tick, intervalMs);
  return {
    tick,
    async stop() { stopped = true; clearInterval(timer); while (busy) await new Promise((r) => setTimeout(r, 10)); },
    samples,
  };
}
