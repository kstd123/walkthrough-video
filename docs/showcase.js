(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const entries = new Map();
  const player = el('player');
  const video = player.querySelector('video');
  const sound = el('sound');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const homeTitle = document.title;
  let active = null;

  // The same static links work without JS and open a dedicated page in a new tab.
  for (const link of document.querySelectorAll('.film')) {
    const item = link.dataset;
    entries.set(item.open, {
      ...item, id: item.open, link, poster: link.querySelector('img').src,
      duration: link.querySelector('.duration').textContent,
      name: link.querySelector('.title').textContent,
    });
  }
  const ids = Array.from(entries.keys());

  // Each cue is an actual timestamp in the corresponding published take.
  const examples = {
    shadcn: {
      prompt: 'Use $walkthrough-video to change the theme in shadcn/ui, round the corners, switch to dark mode and copy the CSS.',
      cues: [[0, 'Pick a color'], [8.2, 'Round corners'], [10.9, 'Go dark'], [13.7, 'Copy CSS']],
    },
    tldraw: {
      prompt: 'Use $walkthrough-video to draw a web app, an API server and a database in tldraw. Connect them and fit the diagram in view.',
      cues: [[0, 'Draw a node'], [5.9, 'Connect API'], [9.6, 'Add database'], [15.9, 'Fit to view']],
    },
    social: {
      prompt: 'Use $walkthrough-video to add a high-priority task on the web, show it on both phones and open it on iOS.',
      cues: [[0, 'Create task'], [6.2, 'Show phones'], [9.7, 'Open task'], [12.8, 'All screens']],
    },
  };
  const demo = el('demo');
  const steps = document.querySelector('.steps');
  const choices = document.querySelectorAll('[data-film]');
  let current, cues, onscreen = false, started = false;

  function runPreview() {
    if (active || document.hidden) return;
    started = true;
    demo.play().catch(() => { /* Controls remain available if autoplay is blocked. */ });
  }
  function syncPreview() {
    if (active || !onscreen || document.hidden) demo.pause();
    else if (!started && !reduced.matches && !navigator.connection?.saveData) runPreview();
  }
  function progress() {
    const time = demo.currentTime;
    cues.forEach(([start], i) => {
      const end = cues[i + 1]?.[0] ?? (demo.duration || Infinity);
      const fraction = Math.min(1, Math.max(0, (time - start) / (end - start)));
      const button = steps.children[i];
      button.style.setProperty('--fill', String(fraction));
      button.setAttribute('aria-pressed', String(time >= start && (time < end || i === cues.length - 1)));
    });
  }
  function selectExample(id, requested = false) {
    if (id === current) { runPreview(); return; }
    current = id;
    const item = entries.get(id);
    const example = examples[id];
    cues = example.cues;
    started = false;
    demo.pause();
    el('demo-error').hidden = true;
    el('demo-name').textContent = item.name + '  /  ' + item.duration;
    el('demo-full').href = item.link.href;
    el('demo-full').dataset.open = id;
    el('prompt').textContent = example.prompt;
    choices.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.film === id)));
    steps.replaceChildren(...cues.map(([time,label]) => {
      const button = document.createElement('button');
      const stamp = document.createElement('span');
      stamp.textContent = '0:' + String(Math.floor(time)).padStart(2, '0');
      button.append(stamp, label);
      button.addEventListener('click', () => { demo.currentTime = time; runPreview(); });
      return button;
    }));
    demo.poster = item.poster;
    if (demo.src !== item.url) demo.src = item.url;
    progress();
    if (requested) runPreview();
  }
  choices.forEach(button => button.addEventListener('click', () => selectExample(button.dataset.film, true)));
  demo.addEventListener('timeupdate', progress);
  demo.addEventListener('play', () => { started = true; });
  demo.addEventListener('error', () => { if (demo.error) el('demo-error').hidden = false; });
  document.addEventListener('visibilitychange', syncPreview);
  selectExample('shadcn');
  new IntersectionObserver(([entry]) => {
    onscreen = entry.intersectionRatio >= .4;
    syncPreview();
  }, {threshold:[0,.4]}).observe(demo);

  for (const link of document.querySelectorAll('a[data-open]')) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(link.dataset.open);
    });
  }
  for (const button of document.querySelectorAll('[data-copy]')) {
    const label = button.textContent;
    let reset;
    button.addEventListener('click', async () => {
      const target = el(button.dataset.copy);
      try {
        await navigator.clipboard.writeText(target.textContent);
        button.textContent = 'Copied!';
        el('notice').textContent = label + ' — copied to clipboard.';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = 'Text selected';
        el('notice').textContent = 'Clipboard unavailable. Copy the selected text manually.';
      }
      clearTimeout(reset);
      reset = setTimeout(() => { button.textContent = label; el('notice').textContent = ''; }, 2000);
    });
  }

  function play() {
    video.play().catch(() => { /* Native controls remain available if autoplay is blocked. */ });
  }
  function open(id) {
    if (active) history.replaceState(history.state, '', '#' + id);
    else history.pushState({fromGallery: true}, '', '#' + id);
    route(true);
  }
  function dismiss() {
    if (history.state?.fromGallery) history.back();
    else {
      history.replaceState(null, '', location.pathname + location.search);
      route();
    }
  }
  function route(interacted = false) {
    const item = entries.get(location.hash.slice(1)) || null;
    if (active === item) return;
    active?.link.removeAttribute('aria-current');
    active = item;
    video.pause();
    if (!item) {
      player.close();
      video.removeAttribute('src');
      video.load();
      document.title = homeTitle;
      syncPreview();
      return;
    }
    item.link.setAttribute('aria-current', 'true');
    if (!item.template) el('more').open = true;
    document.title = item.title + ' · walkthrough-video';
    el('title').textContent = item.title;
    el('facts').textContent = [item.template || 'V2 archive', item.ratio, item.template ? '1080p60' : '60 fps'].join(' · ');
    el('description').textContent = item.description;
    el('source').textContent = item.source;
    el('error').hidden = true;
    video.parentElement.classList.toggle('tall', item.ratio !== '16:9');
    video.poster = item.poster;
    video.src = el('file').href = item.url;
    if (!player.open) {
      syncPreview();
      player.showModal();
    }
    player.scrollTop = 0;
    if (interacted || (item.template && !reduced.matches && !navigator.connection?.saveData)) play();
  }
  function step(by) {
    if (active) open(ids[(ids.indexOf(active.id) + by + ids.length) % ids.length]);
  }
  el('previous').addEventListener('click', () => step(-1));
  el('next-film').addEventListener('click', () => step(1));
  el('close').addEventListener('click', dismiss);
  player.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  player.addEventListener('click', event => { if (event.target === player) dismiss(); });
  player.addEventListener('keydown', event => {
    if (event.target === video || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowRight') step(1);
    if (event.key === 'ArrowLeft') step(-1);
  });
  function updateSound() {
    const audible = !video.muted && video.volume > 0;
    sound.setAttribute('aria-pressed', String(audible));
    sound.querySelector('span').textContent = audible ? 'Mute' : 'Enable sound';
  }
  sound.addEventListener('click', () => {
    video.muted = !video.muted && video.volume > 0;
    if (!video.muted) {
      if (video.volume === 0) video.volume = 1;
      if (video.paused) play();
    }
  });
  video.addEventListener('volumechange', updateSound);
  video.addEventListener('error', () => { if (active) el('error').hidden = false; });
  window.addEventListener('popstate', () => route());
  window.addEventListener('hashchange', () => route());
  updateSound();
  route();
})();
