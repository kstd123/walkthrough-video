// Language describes editorial text and generated input, never the site's UI.
// Keep this module browser-safe. In particular, offline playback uses the locale
// embedded in the plan, independent of the viewer's language.
export const locales = ['en', 'zh-CN', 'ja', 'de'] as const;
export type Locale = (typeof locales)[number];

export function toLocale(name: string): Locale {
  const key = String(name).trim().toLowerCase().replaceAll('_', '-');
  if (/^zh(?:-hans)?(?:-cn|-sg)?$/.test(key)) return 'zh-CN';
  if (/^(en|ja|de)(?:-[a-z]{2})?$/.test(key)) return key.slice(0, 2) as Locale;
  throw Error('Use --locale en, zh-CN, ja or de');
}

// Keep quoting identical in language detection, action splitting and input.
// An apostrophe inside a double-quoted name belongs to the name.
export const literalPattern = /"[^"]*"|“[^”]*”|„[^“]*“|「[^」]*」|『[^』]*』|‘[^’]*’|(?<![A-Za-z0-9])'[^']*'(?![A-Za-z0-9])/gu;
export function quoted(text: string): string | null {
  return text.match(literalPattern)?.[0].slice(1, -1) ?? null;
}
export function detectLocale(text: string): Locale | undefined {
  const sample = text.normalize('NFKC')
    .replace(literalPattern, ' ')
    .toLowerCase();
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]|検索|操作手順|新規作成/u.test(sample)) return 'ja';
  if (/\p{Script=Han}/u.test(sample)) return 'zh-CN';
  if (/[äöüß]|\b(der|das|die|ein(?:e[nrms]?)?|aufgaben?|dann|zeige?|bitte|erstell(?:en|e|t)|suchen?|anlegen|anleitung|und|für|videoanleitung|beide|quelle|tippe|wische|öffne|wähle|kann|wie|meine|nach)\b/u.test(sample)) return 'de';
  if (/\p{Script=Latin}/u.test(sample)) return 'en';
}

export function resolveLocale(explicit?: string, task = '', fallback?: string): Locale {
  if (explicit !== undefined) return toLocale(explicit);
  const detected = detectLocale(task);
  if (detected) return detected;
  try {
    return toLocale((fallback ?? Intl.DateTimeFormat().resolvedOptions().locale).split('.')[0]);
  } catch {
    return 'en';
  }
}

export const copy = {
  en: {
    simulation: 'Studio · UI simulation from source or scene data',
    demo: 'Create a task, then search for it',
    task: 'New task', example: 'New item', title: 'Product walkthrough',
    createTask: 'Create a task', create: 'Start a new item', enter: 'Enter a name', saved: 'Saved', find: 'Find it by name',
    scroll: 'Scroll to see more', select: 'Select the highlighted control',
    tap: 'Tap the highlighted control', tutorial: 'TUTORIAL    /    SIMULATION',
    whatsNew: 'What’s new', open: 'Open', control: 'New control', view: 'A new view',
    results: 'See the results', shipped: 'New in this update', action: 'Try', page: 'New page',
    ready: 'Ready to use', see: 'See', fallback: 'One click',
  },
  'zh-CN': {
    simulation: 'Studio · 源码或场景模拟演示',
    demo: '新建一个任务，然后搜索它',
    task: '新任务', example: '新条目', title: '产品演示',
    createTask: '新建任务', create: '新建一条记录', enter: '输入名称', saved: '已保存', find: '按名称快速找到它',
    scroll: '滚动查看更多', select: '选择标出的控件',
    tap: '轻点标出的控件', tutorial: '操作教程    /    模拟演示',
    whatsNew: '新功能', open: '打开', control: '新增控件', view: '全新视图',
    results: '查看结果', shipped: '本次更新', action: '试用', page: '新页面',
    ready: '现在就能使用', see: '查看', fallback: '轻点一下',
  },
  ja: {
    simulation: 'Studio · ソースまたはシーンから再構成したデモ',
    demo: 'タスクを作成して、検索する',
    task: '新しいタスク', example: '新しい項目', title: '製品デモ',
    createTask: 'タスクを作成', create: '新しく作成', enter: '名前を入力', saved: '保存しました', find: '名前で検索',
    scroll: 'スクロールして続きを表示', select: '強調された項目を選択',
    tap: '強調された項目をタップ', tutorial: '操作ガイド    /    シミュレーション',
    whatsNew: '新機能', open: '開く', control: '新しい操作', view: '新しい画面',
    results: '結果を確認', shipped: '今回の更新', action: '試してみる', page: '新しいページ',
    ready: 'すぐに使えます', see: '表示', fallback: 'クリック',
  },
  de: {
    simulation: 'Studio · UI-Simulation aus Quellcode oder Szenendaten',
    demo: 'Eine Aufgabe erstellen und danach suchen',
    task: 'Neue Aufgabe', example: 'Neuer Eintrag', title: 'Produktdemo',
    createTask: 'Aufgabe anlegen', create: 'Eintrag anlegen', enter: 'Namen eingeben', saved: 'Gespeichert', find: 'Nach Namen suchen',
    scroll: 'Weiter nach unten scrollen', select: 'Markiertes Element auswählen',
    tap: 'Auf das markierte Element tippen', tutorial: 'ANLEITUNG    /    SIMULATION',
    whatsNew: 'Neu', open: 'Öffnen', control: 'Neues Bedienelement', view: 'Neue Ansicht',
    results: 'Ergebnisse ansehen', shipped: 'Neu in diesem Update', action: 'Ausprobieren', page: 'Neue Seite',
    ready: 'Jetzt verfügbar', see: 'Ansehen', fallback: 'Anklicken',
  },
} satisfies Record<Locale, Record<string, string>>;
