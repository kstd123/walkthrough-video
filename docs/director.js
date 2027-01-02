// The gaze and inner lens move independently inside fixed, feathered apertures.
// All coordinates refer to the original 2172 × 724 photo.
(() => {
  const hero = document.querySelector('.hero');
  const photo = hero.querySelector('.director');
  const optics = photo.querySelector('.optics');
  const eyelids = photo.querySelector('.eyelids');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dialog = document.querySelector('#player');
  let relax, idle, visible = false;
  let x = 0, y = 0, targetX = 0, targetY = 0, frame = 0, last = 0;

  function advance(time) {
    const dt = last ? Math.min(70, time - last) : 16;
    last = time;
    const amount = 1 - Math.exp(-dt / 78);
    x += (targetX - x) * amount;
    y += (targetY - y) * amount;
    const moving = Math.hypot(targetX - x, targetY - y) > .005;
    if (!moving) { x = targetX; y = targetY; }
    optics.style.setProperty('--look-x', (x * .53).toFixed(3) + 'cqw');
    optics.style.setProperty('--look-y', (y * .33).toFixed(3) + 'cqw');
    optics.style.setProperty('--focus-x', (x * 1.24).toFixed(3) + 'cqw');
    optics.style.setProperty('--focus-y', (y * .91).toFixed(3) + 'cqw');
    frame = moving ? requestAnimationFrame(advance) : 0;
    if (!moving) last = 0;
  }
  function gaze(dx, dy) {
    const distance = Math.hypot(dx, dy, .13);
    targetX = dx / distance;
    targetY = dy / distance;
    if (!frame) frame = requestAnimationFrame(advance);
  }
  function track(e) {
    if (reduced.matches || dialog.open || !visible) return;
    const box = photo.getBoundingClientRect();
    gaze((e.clientX - box.left) / box.width - .506, (e.clientY - box.top - box.height * .52) / box.width);
    clearTimeout(relax);
    if (e.pointerType === 'touch') relax = setTimeout(() => gaze(0, 0), 1250);
  }
  function blink() {
    if (!eyelids.animate) return;
    eyelids.getAnimations().forEach(a => a.cancel());
    eyelids.animate([{opacity:0}, {opacity:1,offset:.24}, {opacity:1,offset:.62}, {opacity:0}], 315);
  }
  function schedule() {
    clearTimeout(idle);
    if (!visible || reduced.matches || dialog.open || document.hidden) return;
    idle = setTimeout(() => { blink(); schedule(); }, 4300 + Math.random() * 2800);
  }
  hero.addEventListener('pointermove', track);
  hero.addEventListener('pointerdown', track);
  hero.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') gaze(0,0); });
  hero.querySelector('#cat').addEventListener('click', () => { blink(); schedule(); });
  reduced.addEventListener('change', () => { gaze(0,0); schedule(); });
  document.addEventListener('visibilitychange', schedule);
  new MutationObserver(schedule).observe(dialog, {attributes:true, attributeFilter:['open']});
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) gaze(0,0);
    schedule();
  }).observe(hero);
})();
