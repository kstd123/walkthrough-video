// Keep the checks shared by planning and execution. Never use a successful
// match in the planner as permission to click a control that changed on hover.
export const DANGER = /delete|remove|log ?out|sign ?out|unsubscribe|\bpay\b|buy|purchase|checkout|cancel subscription|discard|reset|clear all|destroy|deactivate|erase|publish|send|share|invite|删除|移除|退出|登出|注销|支付|付款|购买|结算|清空|销毁|发送|发布|分享|邀请|群发|推送|削除|消去|ログアウト|解除|解約|購入|支払|注文|送信|公開|共有|招待|退会|キャンセル料|初期化|löschen|lösche|entfernen|entferne|abmelden|ausloggen|kündigen|bezahlen|zahlen|kaufen|bestellen|versenden|veröffentlichen|teilen|einladen|zurücksetzen|deaktivieren|überweisen|abschicken|absenden|abonnieren|passwort|kennwort|bestätigungscode|パスワード|認証コード|暗証番号/i;

export function unsafeAction(...parts) {
  const text = parts.filter(Boolean).join(' ').normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');
  return DANGER.test(text);
}

export function assertTaskSafe(task) {
  if (unsafeAction(task))
    throw Error('Unsafe auto task. Use a reviewed storyboard in a disposable environment.');
}

// Runs in the page. Ignore editable values. Read the actual label, including
// icon-only buttons, and the destination of a form submit or a link.
export function controlSignals(el) {
  const target = el.closest('button,a[href],[role="button"],[role="link"],[role="menuitem"]') || el;
  const labels = (target.getAttribute('aria-labelledby') || '').split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent);
  return [
    target.innerText, target.id, target.title, target.name, target.getAttribute('aria-label'),
    target.getAttribute('data-testid'), target.getAttribute('data-test'), target.getAttribute('data-demo'),
    target.getAttribute('href'), target.getAttribute('formaction'),
    target.type === 'submit' && target.form?.getAttribute('action'),
    ['button', 'submit'].includes(target.type) && target.value,
    ...Array.from(target.labels || [], (label) => label.innerText), ...labels,
  ].filter(Boolean).join(' ');
}

// Reject unsupported combinations before a server, browser or recorder starts.
export function checkPreviewFlags(args, legacy = false) {
  const cmd = args[0];
  for (const arg of args) {
    if (arg === '--plan-only' && (cmd === 'auto' ||
        (!legacy && (cmd === 'demo' || /^https?:\/\//i.test(cmd) || /^--url(?:=|$)/.test(cmd))))) continue;
    if (arg === '--dry-run' && cmd === 'launch') continue;
    if (/^--(plan-only|dry-run)(=|$)/.test(arg))
      throw Error('Unsupported ' + arg + ' for ' + cmd + '. Use auto --plan-only or launch --dry-run.');
  }
}
