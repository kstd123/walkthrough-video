// Evaluated in the product page. Only counts and geometry leave the page.
export function visibility(el: Element) {
  const rect = el.getBoundingClientRect();
  const viewport = window.visualViewport;
  const keyboard = (navigator as Navigator & {
    virtualKeyboard?: { boundingRect?: DOMRectReadOnly };
  }).virtualKeyboard?.boundingRect;
  let left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
  let right = left + (viewport?.width ?? innerWidth), bottom = top + (viewport?.height ?? innerHeight);
  const editable = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const range = document.createRange();
  range.selectNodeContents(el);
  const glyph = range.getBoundingClientRect();
  const area = !editable && glyph.width > 0 && glyph.height > 0 ? glyph : rect;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const bounds = node.getBoundingClientRect();
    if (/hidden|clip|scroll|auto/.test(style.overflowX)) {
      left = Math.max(left, bounds.left);
      right = Math.min(right, bounds.right);
    }
    if (/hidden|clip|scroll|auto/.test(style.overflowY)) {
      top = Math.max(top, bounds.top);
      bottom = Math.min(bottom, bounds.bottom);
    }
  }
  const clipped = area.left < left - 1 || area.top < top - 1 || area.right > right + 1 ||
    area.bottom > bottom + 1 || (editable && (el.scrollWidth > el.clientWidth + 2 ||
      el.scrollHeight > el.clientHeight + 2));
  let obscured = 0, covered = false;
  for (const u of [0.12, 0.5, 0.88]) for (const v of [0.24, 0.5, 0.76]) {
    const x = area.x + u * area.width, y = area.y + v * area.height;
    const underKeyboard = !!keyboard && keyboard.height > 0 && x >= keyboard.left &&
      x <= keyboard.right && y >= keyboard.top && y <= keyboard.bottom;
    covered ||= underKeyboard;
    const hit = document.elementFromPoint(x, y);
    if (underKeyboard || !hit || (!el.contains(hit) && !hit.contains(el))) obscured++;
  }
  if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) obscured = 9;
  return { clipped, obscured, covered };
}
