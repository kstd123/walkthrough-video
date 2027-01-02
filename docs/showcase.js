(() => {
  'use strict';
  const repository = 'https://raw.githubusercontent.com/kstd123/walkthrough-video/';
  const films = repository + '37259c640d12864097f5328ab6b79de45a79231b/films/';
  const archive = repository + '919d3dded992a58a0702e61a89eedc636170c989/showcase/';
  const tasks = repository + '1a6c365b917eb48251082a3a2156282a893cb543/lumo/en/';
  const featured = [
    {
      id: 'social', name: 'Lumo', slug: 'lumo-sync', duration: '0:15',
      topic: 'Sync a task across web, iOS and Android', template: 'Dark Devtool',
      title: 'Lumo across devices',
      description: 'Create a high-priority task on the web, watch both phones update, then open it on iOS.',
      source: 'Recorded on the web, iOS Simulator and Android Emulator. The three recordings were edited together for timing.',
    },
    {
      id: 'shadcn', name: 'shadcn/ui', duration: '0:17',
      topic: 'Design a theme and copy the CSS', template: 'Gradient Launch',
      title: 'Build a theme in shadcn/ui',
      description: 'Try three colors, round the corners, switch to dark mode and copy the theme CSS.',
      source: 'Recorded in the shadcn/ui project builder.',
    },
    {
      id: 'tldraw', name: 'tldraw', duration: '0:18',
      topic: 'Draw an architecture diagram', template: 'Keynote Minimal',
      title: 'Draw an architecture diagram in tldraw',
      description: 'Connect a web app, an API server and a database, then zoom out to see the whole system.',
      source: 'Recorded on a blank canvas with keyboard shortcuts, pointer drags and text input.',
    },
    {
      id: 'radix', name: 'Radix Themes', duration: '0:11',
      topic: 'Preview colors, radius and dark mode', template: 'Gradient Launch',
      title: 'Restyle a page in Radix Themes',
      description: 'Choose an accent color, soften the corners, preview dark mode and copy the theme configuration.',
      source: 'Recorded in the Radix Themes playground.',
      url: repository + '380b2dcd64a151728d3103aadf5163e955c000ae/films/radix.mp4',
    },
    {
      id: 'react-flow', name: 'React Flow', duration: '0:21',
      topic: 'Connect a new branch and fit the graph', template: 'Keynote Minimal',
      title: 'Rearrange a graph in React Flow',
      description: 'Drag three nodes into place, connect a new branch and fit the finished graph in view.',
      source: 'Recorded on the React Flow playground canvas.',
      url: repository + '380b2dcd64a151728d3103aadf5163e955c000ae/films/react-flow.mp4',
    },
    {
      id: 'convex', name: 'Convex Chat', duration: '0:13',
      topic: 'Send one message to two phones', template: 'Dark Devtool',
      title: 'Watch a message arrive on iOS and Android',
      description: 'Send a launch update from the web and watch the same message appear on both mobile clients.',
      source: 'Recorded with a local Convex backend and React Native clients in Expo Go on iOS and Android simulators. Edited for timing.',
      url: repository + '380b2dcd64a151728d3103aadf5163e955c000ae/films/convex.mp4',
    },
  ];
  // Keep published hashes, including #social for the three-screen film.
  const collections = [
    ['Web apps', archive, [
      ['grafana', 'Grafana Play', 'Change the time range', '0:19', 'saas/02-grafana-play'],
      ['excalidraw', 'Excalidraw', 'Connect two nodes', '0:28', 'saas/04-excalidraw-whiteboard'],
      ['hoppscotch', 'Hoppscotch', 'Inspect a JSON response', '0:18', 'saas/03-hoppscotch-api'],
      ['plausible', 'Plausible', 'Filter traffic by source', '0:20', 'saas/01-plausible-analytics'],
      ['github', 'GitHub Issues', 'Find an issue', '0:20', 'saas/05-github-issues'],
      ['tailwind', 'Tailwind Play', 'Build a button', '0:23', 'saas/06-tailwind-play'],
    ]],
    ['One task, two cuts', tasks, [
      ['lumo', 'Lumo Tasks', 'Create a task and find it', '0:18', 'lumo-16x9'],
      ['lumo-portrait', 'Lumo Tasks', 'Create a task and find it', '0:18', 'lumo-9x16', '9:16'],
    ]],
    ['Compare the templates', archive, [
      ['keynote', 'Keynote Minimal', 'Lumo Tasks', '0:27', 'keynote-minimal_16x9'],
      ['gradient', 'Gradient Launch', 'Lumo Tasks', '0:27', 'gradient-launch_16x9'],
      ['dark', 'Dark Devtool', 'Lumo Tasks', '0:27', 'dark-devtool_16x9'],
      ['editorial', 'Editorial Warm', 'Lumo Tasks', '0:28', 'editorial-warm_16x9'],
      ['material', 'Material Light', 'Lumo Tasks', '0:27', 'material-light_16x9'],
      ['social-vertical', 'Social Vertical', 'Lumo Tasks', '0:26', 'social-vertical_9x16', '9:16'],
      ['keynote-square', 'Keynote Minimal', 'Lumo Tasks', '0:27', 'aspects/keynote-minimal_1x1', '1:1'],
      ['gradient-square', 'Gradient Launch', 'Lumo Tasks', '0:27', 'aspects/gradient-launch_1x1', '1:1'],
    ]],
  ];

  const el = id => document.getElementById(id);
  const entries = new Map();
  const player = el('player');
  const video = player.querySelector('video');
  const sound = el('sound');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const homeTitle = document.title;
  const still = name => 'films/' + name + '.webp';
  let active = null;

  function add(parent, item) {
    const link = el('card').content.firstElementChild.cloneNode(true);
    link.href = '#' + item.id;
    const slug = item.slug || item.id;
    link.querySelector('img').src = still(slug);
    link.querySelector('.duration').textContent = item.duration;
    link.querySelector('.title').textContent = item.name;
    link.querySelector('.topic').textContent = item.topic + (item.ratio ? ' · ' + item.ratio : '');
    parent.append(link);
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(item.id);
    });
    entries.set(item.id, {
      url: films + slug + '.mp4', poster: still(slug), ratio: '16:9', link, ...item,
    });
  }
  for (const item of featured) add(el('featured'), item);
  for (const [heading, base, group] of collections) {
    const h = document.createElement('h3');
    const grid = document.createElement('div');
    h.textContent = heading;
    grid.className = 'collection';
    el('archive').append(h, grid);
    for (const [id, name, topic, duration, file, ratio = '16:9'] of group) {
      add(grid, {id, name, topic, duration, ratio, title: name, description: topic,
        url: base + file + '.mp4', source: 'Recorded with walkthrough-video V2.'});
    }
  }
  el('count').textContent = (entries.size - featured.length) + ' films';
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
    el('demo-full').href = '#' + id;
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
    demo.src = item.url;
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

  for (const link of document.querySelectorAll('a[aria-haspopup="dialog"][href^="#"]')) {
    if (link.classList.contains('film')) continue;
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(link.hash.slice(1));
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
