import assert from 'node:assert/strict';
import test from 'node:test';
import { locales, copy, resolveLocale, detectLocale, quoted } from '../packages/cli/src/locale.ts';
import { splitClauses, detectIntent } from '../packages/cli/src/auto.mjs';
import { assertTaskSafe } from '../packages/cli/src/safety.mjs';
import { mobilePlan } from '../packages/cli/src/mobile/plan.ts';
import { validateMobileFlags } from '../packages/cli/src/mobile/run.ts';
import { caption } from '../packages/cli/src/studio/validate.ts';

test('the requested language wins over app labels, host locale and session defaults', () => {
  for (const lang of locales) {
    assert.equal(detectLocale(copy[lang].demo), lang);
    assert.equal(resolveLocale(lang, '点击搜索', 'en-US'), lang);
    assert.deepEqual(splitClauses(copy[lang].demo).map(detectIntent), ['create', 'search']);
  }
  assert.equal(resolveLocale(undefined, 'Tap “新しいタスク”'), 'en');
  assert.equal(resolveLocale(undefined, "Search for '折扣'"), 'en');
  assert.equal(resolveLocale(undefined, 'Search for ‘注文’'), 'en');
  assert.equal(quoted('Search for "Sam\'s work and play"'), "Sam's work and play");
  assert.equal(quoted('Erstelle „Plan, Team und Code“'), 'Plan, Team und Code');
  assert.equal(detectIntent('「Create」を検索する'), 'search');
  assert.equal(resolveLocale(undefined, '「New task」をタップする'), 'ja');
  assert.equal(resolveLocale(undefined, 'Tippe auf „Neuer Eintrag“'), 'de');
  assert.equal(resolveLocale(undefined, '', 'zh_CN.UTF-8'), 'zh-CN');
  assert.equal(resolveLocale(undefined, '', 'de_AT.UTF-8'), 'de');
  assert.equal(resolveLocale(undefined, '', 'C'), 'en');
  assert.throws(() => resolveLocale('it-IT'), /--locale/);
});

test('quoted values cannot split a web request into extra steps', () => {
  for (const task of [
    'Create a task called "Arts and crafts", then search for it',
    '新建任务“设计，开发”，然后搜索它',
    '「デザイン、制作」タスクを作成して、検索する',
    'Erstelle eine Aufgabe „Design und Code“ und dann suche danach',
  ]) {
    assert.deepEqual(splitClauses(task).map(detectIntent), ['create', 'search'], task);
  }
});

test('literal gestures preserve the displayed UI while the request language varies', () => {
  for (const task of [
    'Open Inbox, then tap Filter, see Unread',
    '打开 Inbox，然后点击 Filter，看到 Unread。',
    'Öffne „Inbox“, dann tippe auf „Filter“, erwarte „Unread“.',
    '「Inbox」を開く、次に「Filter」をタップ、「Unread」が表示される。',
  ]) {
    const plan = mobilePlan({ task, platform: 'android' });
    assert.equal(plan.needsReview, false, task);
    assert.deepEqual(plan.story!.steps.map((s) => [s.target, s.expect]),
      [['text:Inbox', 'text:Filter'], ['text:Filter', 'text:Unread']]);
  }
  for (const task of [
    'Gib „Oslo“ in id:search ein, erwarte Treffer',
    'id:searchに「Oslo」を入力、「Treffer」を確認',
  ]) {
    const step = mobilePlan({ task, platform: 'ios' }).story!.steps[0];
    assert.deepEqual([step.action, step.text, step.target, step.expect], ['type', 'Oslo', 'id:search', 'text:Treffer']);
  }
  for (const task of [
    'Wische nach oben auf id:list, erwarte „Heute“',
    'id:listを上にスワイプ、「Heute」を確認',
  ]) {
    const step = mobilePlan({ task, platform: 'ios' }).story!.steps[0];
    assert.deepEqual([step.action, step.direction, step.target], ['swipe', 'up', 'id:list']);
  }
  const quoted = mobilePlan({ task: 'Tap "Canvas, then open Items", see Empty', platform: 'ios' });
  assert.equal(quoted.story!.steps.length, 1);
  assert.equal(quoted.story!.steps[0].target, 'text:Canvas, then open Items');
});

test('missing results stop mobile planning and sensitive actions fail closed', () => {
  for (const task of ['Tippe auf Start', '「開始」をタップ'])
    assert.equal(mobilePlan({ platform: 'ios', task }).needsReview, true);
  for (const task of ['Tippe auf Löschen', '「削除」をタップ', '「送信」をタップ', 'Tippe auf Absenden']) {
    assert.throws(() => mobilePlan({ platform: 'android', task }), /Unsafe/);
    assert.throws(() => assertTaskSafe(task), /Unsafe/);
  }
  for (const label of ['Passwort', 'パスワード', '認証コード', 'Kartennummer']) {
    assert.throws(() => caption(label), /sensitive/);
    assert.throws(() => mobilePlan({ task: 'Tap ' + label + ', see Panel', platform: 'ios' }), /Unsafe/);
  }
  validateMobileFlags({ _: ['mobile', 'plan'], locale: 'ja' });
  assert.throws(() => validateMobileFlags({ _: ['mobile', 'plan'], locale: 'bogus' }), /--locale/);
});
