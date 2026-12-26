import { configureFilmFonts, drawFrame } from './canvas-film.ts';
import { compile, type Plan } from './plan.ts';
import { changeSteps, type EditorModel, type Changes } from './editor.ts';
import type { Options } from './common.ts';
import { el, mount, t } from './player-shell.ts';

type Review = { plan: Plan; editor?: EditorModel; logo: boolean; audio: boolean };

// Preserve the reason stored in the capture for the report and translate only
// the player controls. Existing timelines have the same Chinese labels.
const shotLabels: Record<string, () => string> = {
  退出到全景: () => t('Return to wide shot', '退出到全景', '全体に戻る', 'Zur Gesamtansicht'),
  保持当前构图: () => t('Keep framing', '保持当前构图', '構図を保つ', 'Ausschnitt beibehalten'),
  '结果已出现，转向反馈': () => t('Show the result', '结果已出现，转向反馈', '結果を表示', 'Ergebnis zeigen'),
  建立弹窗构图: () => t('Frame the dialog', '建立弹窗构图', 'ダイアログを表示', 'Dialog einrahmen'),
  跟随操作区: () => t('Follow the action', '跟随操作区', '操作を追う', 'Aktion folgen'),
  主体仍在安全区: () => t('Keep subject in frame', '主体仍在安全区', '対象を画面内に保つ', 'Motiv im Bild halten'),
  操作中固定镜头: () => t('Hold during action', '操作中固定镜头', '操作中は固定', 'Während der Aktion halten'),
  '停留太短，保留稳定镜头': () => t('Hold for a short step', '停留太短，保留稳定镜头', '短い操作では固定', 'Bei kurzem Schritt halten'),
};
function shotReason(reason: string) {
  const suffix = '，在语义边界切镜';
  const cut = reason.endsWith(suffix);
  const label = cut ? reason.slice(0, -suffix.length) : reason;
  const localized = Object.hasOwn(shotLabels, label) ? shotLabels[label]() : label;
  return localized + (cut ? t(' · Cut at step boundary', suffix, '・場面転換', ' · Schnitt beim Wechsel') : '');
}

function bytes(id: string, type = '') {
  const s = el(id).textContent!;
  const native = (
    Uint8Array as typeof Uint8Array & { fromBase64?(s: string): Uint8Array<ArrayBuffer> }
  ).fromBase64;
  const data = native ? native(s) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Blob([data], { type });
}

function time(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    pad(Math.floor(seconds / 60)) +
    ':' +
    pad(Math.floor(seconds) % 60) +
    '.' +
    pad(Math.floor(seconds * 100) % 100)
  );
}

async function start() {
  const source: Review = JSON.parse(el('model').textContent!);
  el('model').remove();
  mount(source.plan.locale);
  const { editor } = source;
  let plan = source.plan,
    doc = editor?.doc;
  let n = 0,
    hd = false,
    drawing = 0,
    playing = false,
    raf = 0,
    started = 0;
  const undo: Changes[] = [],
    redo: Changes[] = [];
  const patch = () => undo.at(-1);
  const currentStep = () => doc?.steps.find((s: Options) => s.step === plan.frames[n].step);
  const button = (id: string) => el<HTMLButtonElement>(id);
  const canvas = document.querySelector('canvas')!;
  const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' })!;
  canvas.width = plan.width;
  canvas.height = plan.height;
  const seekBar = el<HTMLInputElement>('seek'),
    camera = el<HTMLSelectElement>('camera');
  const caption = el<HTMLTextAreaElement>('caption'),
    hold = el<HTMLInputElement>('hold');
  const audio = source.audio ? new Audio(URL.createObjectURL(bytes('audio', 'audio/wav'))) : null;
  const useAudio = () => audio && !patch() && !audio.muted;
  const play = button('play'),
    hdButton = button('hd');
  const report = (e: unknown) => {
    el('problem').textContent = String(e);
    stop();
  };
  el('name').textContent = plan.brand.name || plan.template.name;
  document.title = el('name').textContent + ' · Walkthrough';
  el('format').textContent = plan.width + ' × ' + plan.height + ' · ' + plan.fps + ' fps';
  el('actions').hidden = !editor;
  document.body.className =
    plan.height > plan.width ? 'portrait' : plan.height === plan.width ? 'square' : '';
  button('mute').hidden = !audio;
  // Studio paints from scene data at export resolution on every seek.
  hdButton.hidden = !!plan.studio;
  await configureFilmFonts();
  const logo = source.logo ? await createImageBitmap(bytes('logo')) : undefined;

  // Keep a bounded decode cache. A scrub request supersedes an in-flight paint:
  // slow HD image decodes must never replace the frame selected afterwards.
  const cache = new Map<string, Promise<ImageBitmap>>();
  function image(name: string) {
    const key = (hd ? 'h' : 'p') + name;
    let pending = cache.get(key);
    if (pending) cache.delete(key);
    else {
      const proxy = {
        resizeWidth: Math.min(880, editor?.tl.capture.width ?? 880),
        resizeQuality: 'high' as const,
      };
      pending = createImageBitmap(bytes('frame-' + name), hd ? {} : proxy);
    }
    cache.set(key, pending);
    if (cache.size > (hd ? 4 : 8)) {
      const oldest = cache.keys().next().value!;
      cache.get(oldest)!.then(
        (bitmap) => bitmap.close(),
        () => {},
      );
      cache.delete(oldest);
    }
    return pending;
  }
  async function paint() {
    const index = ++drawing;
    const file = plan.frames[n].file;
    try {
      const bitmap = file ? await image(file) : undefined;
      if (index !== drawing) return;
      drawFrame(ctx, plan, { image: bitmap, logo }, n);
      canvas.dataset.frame = String(n);
      canvas.dataset.quality = hd ? 'full' : 'proxy';
      for (let i = n + 1; i < Math.min(n + 8, plan.frames.length); ++i) {
        const next = plan.frames[i].file;
        if (next && file !== next) {
          image(next).catch(() => {});
          break;
        }
      }
    } catch (err) {
      if (index === drawing) report(err);
    }
  }

  function controls() {
    const f = plan.frames[n],
      step = currentStep();
    el('controls').hidden = !step || !!f.card;
    el('step').textContent = f.card
      ? t('Title card', '标题卡', 'タイトル', 'Titelkarte')
      : t('Step ', '步骤 ', 'ステップ ', 'Schritt ') + (f.step + 1);
    el('card').hidden = !!step && !f.card;
    el('card').textContent = f.card?.title || f.caption || '';
    if (!step || f.card) return;
    const value =
      step.caption ??
      editor?.tl.events.find((e) => e.step === f.step && e.type === 'caption')?.text ??
      '';
    if (caption.value !== value) caption.value = value;
    camera.replaceChildren(
      new Option(t('Auto', '自动', '自動', 'Auto'), 'auto'),
      new Option(t('Locked', '锁定', '固定', 'Fest'), 'lock'),
      new Option(t('Wide', '全景', '全体', 'Weit'), 'wide'),
    );
    const scales = new Set([1.2, 1.4, 1.6, ...(typeof step.zoom === 'number' ? [step.zoom] : [])]);
    for (const z of scales) camera.add(new Option(z + '×', String(z)));
    camera.value = step.lock ? 'lock' : step.zoom === false ? 'wide' : (step.zoom ?? 'auto');
    hold.value = String((step.holdMs || 0) / 1000);
    button('plus').disabled = (step.holdMs || 0) > 59000;
  }
  let lastShot = -1;
  function show(index: number, force = false) {
    const previous = plan.frames[n];
    n = Math.max(0, Math.min(index, plan.frames.length - 1));
    const f = plan.frames[n];
    if (force || f.step !== previous?.step || !!f.card !== !!previous?.card) controls();
    seekBar.value = String(n);
    el('time').textContent = time(n / plan.fps) + ' / ' + time(plan.frames.length / plan.fps);
    el('counter').textContent = t('Frame ', '第 ', '', 'Bild ') + (n + 1) + t('', ' 帧', ' フレーム', '');
    el('zoom').textContent = f.card ? '' : f.camera.z.toFixed(2) + '×';
    const shot = plan.decisions.findLastIndex((d) => d.frame <= n);
    if (force || lastShot !== shot) {
      const children = el('shots').children;
      children[lastShot]?.setAttribute('aria-pressed', 'false');
      children[shot]?.setAttribute('aria-pressed', 'true');
      lastShot = shot;
    }
    void paint();
  }
  function playbackButton() {
    play.dataset.playing = String(playing);
    play.title = playing ? t('Pause', '暂停', '一時停止', 'Pause') : t('Play', '播放', '再生', 'Abspielen');
    play.setAttribute('aria-label', play.title);
  }
  function stop() {
    cancelAnimationFrame(raf);
    audio?.pause();
    playing = false;
    playbackButton();
  }
  function seek(index: number) {
    stop();
    show(index);
  }
  function tick(now: number) {
    if (!playing) return;
    const seconds = useAudio() ? audio!.currentTime : (now - started) / 1000;
    const index = Math.floor(seconds * plan.fps);
    if (index !== n) show(index);
    if (index >= plan.frames.length || (useAudio() && audio!.ended)) stop();
    else raf = requestAnimationFrame(tick);
  }
  function toggle() {
    if (playing) return stop();
    if (n === plan.frames.length - 1) show(0);
    started = performance.now() - (n * 1000) / plan.fps;
    playing = true;
    playbackButton();
    if (useAudio()) {
      audio!.currentTime = n / plan.fps;
      audio!.play().catch((err) => {
        if (playing && useAudio() && err.name !== 'AbortError') report(err);
      });
    }
    raf = requestAnimationFrame(tick);
  }
  function quality() {
    hdButton.setAttribute('aria-pressed', String(hd));
    hdButton.textContent = hd ? t('Full', '原尺寸素材', '原寸', 'Original') : t('Proxy', '轻量预览', '軽量', 'Vorschau');
    hdButton.title = hd
      ? t('Switch to proxy', '切换轻量预览', '軽量プレビューに切り替え', 'Zur Vorschau wechseln')
      : t('Switch to full resolution', '切换原尺寸素材', '原寸に切り替え', 'Zur vollen Auflösung wechseln');
  }
  function refresh(index: number) {
    seekBar.max = String(plan.frames.length - 1);
    button('undo').disabled = !undo.length;
    button('redo').disabled = !redo.length;
    button('save').disabled = !undo.length;
    button('mute').disabled = !!patch();
    el('hint').textContent = patch()
      ? t('Edits preview silently. Send the saved changes file to your agent to render with sound.', '试剪时静音。将修改文件交给助手，重新导出带声音的成片。', '編集中のプレビューは無音です。保存した変更ファイルをエージェントに渡すと音声付きで書き出せます。', 'Die Bearbeitung ist stumm. Übergib die gespeicherten Änderungen deinem Agenten für den Export mit Ton.')
      : editor
        ? t('Jump to a camera move to edit the step. Arrow keys move one frame.', '点击下方镜头可调整当前步骤。键盘左右键可逐帧检查。', '下のカメラワークを選んで編集できます。左右の矢印キーで 1 フレームずつ移動します。', 'Wähle unten eine Kamerafahrt zum Bearbeiten. Die Pfeiltasten gehen ein Bild vor oder zurück.')
        : t('Use the arrow keys to step through frames.', '键盘左右键可逐帧检查。', '左右の矢印キーで 1 フレームずつ移動します。', 'Mit den Pfeiltasten bildweise navigieren.');
    el('warnings').textContent = [plan.notice, ...plan.warnings].filter(Boolean).join('\n');
    el('shots').parentElement!.hidden = !plan.decisions.length;
    el('shots').replaceChildren(
      ...plan.decisions.map((d) => {
        const item = document.createElement('button');
        const stamp = document.createElement('span');
        stamp.className = 'position';
        stamp.textContent = (d.frame / plan.fps).toFixed(1) + 's';
        item.append(stamp, shotReason(d.reason));
        item.setAttribute('aria-pressed', 'false');
        item.onclick = () => seek(d.end);
        return item;
      }),
    );
    show(index, true);
  }

  // Compile a complete candidate before replacing the current state. An invalid
  // change cannot damage the last successful timeline or its undo stack.
  function apply(edit: Changes | undefined, accept: () => void) {
    if (!editor) return;
    stop();
    try {
      const nextDoc = edit ? changeSteps(editor.doc, edit, editor.tl.captureId) : editor.doc;
      const nextPlan = edit
        ? compile(editor.tl, nextDoc, source.plan.template, {
            ...editor.opts,
            brandData: source.plan.brand,
          })
        : source.plan;
      const anchor = plan.frames[n];
      const sameStep = nextPlan.frames.findIndex(
        (f) => f.step === anchor.step && f.t >= anchor.t && !f.card,
      );
      accept();
      plan = nextPlan;
      doc = nextDoc;
      el('problem').textContent = '';
      refresh(sameStep < 0 ? n : sameStep);
    } catch (error) {
      controls();
      report(error);
    }
  }
  function change(values: Options) {
    const current = currentStep();
    if (!editor || !current) return;
    const steps = structuredClone(patch()?.steps || []);
    let target = steps.find((item) => item.id === current.id);
    if (!target) steps.push((target = { id: current.id }));
    Object.assign(target, values);
    const next = { captureId: editor.tl.captureId, steps };
    apply(next, () => {
      undo.push(next);
      if (undo.length > 60) undo.shift();
      redo.length = 0;
    });
  }
  button('undo').onclick = () => {
    if (undo.length) apply(undo.at(-2), () => redo.push(undo.pop()!));
  };
  button('redo').onclick = () => {
    if (redo.length) apply(redo.at(-1), () => undo.push(redo.pop()!));
  };
  caption.oninput = () => change({ caption: caption.value });
  camera.onchange = () => {
    const v = camera.value;
    change({
      lock: v === 'lock',
      zoom: v === 'wide' ? false : ['auto', 'lock'].includes(v) ? 'auto' : Number(v),
    });
  };
  hold.onchange = () => change({ holdMs: Math.round(Number(hold.value) * 1000) });
  button('plus').onclick = () => change({ holdMs: (currentStep()?.holdMs || 0) + 1000 });
  button('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(patch(), null, 2)], { type: 'application/json' }),
    );
    a.download = 'walkthrough-changes.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  canvas.onclick = play.onclick = toggle;
  seekBar.oninput = () => seek(Number(seekBar.value));
  button('prev').onclick = () => seek(n - 1);
  button('next').onclick = () => seek(n + 1);
  hdButton.onclick = () => {
    hd = !hd;
    quality();
    void paint();
  };
  button('mute').onclick = () => {
    if (!audio) return;
    const resume = playing;
    stop();
    audio.muted = !audio.muted;
    button('mute').setAttribute('aria-pressed', String(audio.muted));
    if (resume) toggle();
  };
  button('fullscreen').onclick = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else document.querySelector('article')!.requestFullscreen().catch(report);
  };
  document.addEventListener('keydown', (event) => {
    if (
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      (event.target as HTMLElement).closest('input, textarea, select, button')
    )
      return;
    if (event.key === 'ArrowLeft') seek(n - 1);
    else if (event.key === 'ArrowRight') seek(n + 1);
    else if (event.code === 'Space') toggle();
    else return;
    event.preventDefault();
  });
  quality();
  playbackButton();
  refresh(0);
}

start().catch((error) => {
  if (!el('problem')) mount();
  el('problem').textContent = String(error);
});
