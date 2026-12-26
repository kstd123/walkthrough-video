import { resolveLocale, type Locale } from './locale.ts';

let locale: Locale = 'en';
export const t = (en: string, cn: string, ja: string, de: string) =>
  ({ en, 'zh-CN': cn, ja, de })[locale];
export const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id)! as T;

const icon = (d: string) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
const button = (id: string, title: string, path: string) =>
  '<button id="' +
  id +
  '" aria-label="' +
  title +
  '" title="' +
  title +
  '">' +
  icon(path) +
  '</button>';

export function mount(language?: string) {
  // Older projects may omit a locale or carry an editor-specific language tag.
  locale = resolveLocale(undefined, '', language || navigator.language);
  document.documentElement.lang = locale;
  const style = document.createElement('style');
  style.textContent = `
  :root{color-scheme:dark;--bg:#101114;--edge:#303135;--fg:#f1f1f4;--muted:#a4a7b1;--key:#bcaffa;
    font:14px "Walkthrough Inter",system-ui,sans-serif;background:var(--bg);color:var(--fg)}
  *{box-sizing:border-box} body,h1,h2,p{margin:0} [hidden]{display:none!important}
  main{width:min(1540px,100%);margin:auto;padding:0 clamp(14px,2.4vw,42px) 24px}
  header,.row,.tools,.bar,label{display:flex;align-items:center;gap:10px}
  header{padding:18px 0}h1{font-size:16px;letter-spacing:-.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  header svg{color:var(--key);width:26px;height:26px;fill:currentColor;flex:none}
  header .row{margin-left:auto;flex:none;gap:5px}
  .muted,small,p{color:var(--muted);font-size:13px;line-height:1.5}
  #format{white-space:nowrap;font-size:12px}
  :focus-visible{outline:2px solid var(--key);outline-offset:3px}
  button,input,textarea,select{font:inherit;color:inherit;margin:0;min-width:0}
  button,select{border:0;border-radius:8px;background:#2c2d33;padding:8px 12px;cursor:pointer;min-height:36px}
  button{display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:550}
  button:enabled:hover{background:#41424a}button:disabled{cursor:default;opacity:.52}
  button[aria-pressed=true]{color:var(--key);background:#312d49}
  #save{padding-inline:17px;margin-left:6px;color:#171526;background:var(--key)}
  #save:enabled:hover{background:#d6cdff}
  .workspace{display:grid;grid-template-columns:minmax(0,1fr) clamp(268px,22vw,322px);gap:18px}
  article,aside{border:1px solid var(--edge);border-radius:15px;background:#191a1e;min-width:0;overflow:hidden}
  article{display:flex;flex-direction:column}
  .stage{display:grid;place-items:center;background:#08090b;height:clamp(360px,62vh,820px);flex:auto;min-height:0}
  article:fullscreen .stage{height:0;flex-grow:1}
  canvas{width:100%;height:100%;position:absolute;inset:0;object-fit:contain;cursor:pointer}.stage{position:relative}
  .bar{gap:16px;padding:0 14px 12px}
  #seek{display:block;width:calc(100% - 36px);accent-color:var(--key);cursor:pointer;height:24px;margin:9px 18px}
  .tools{gap:2px}.bar>.tools:last-child{margin-left:auto}
  .tools button,header button{padding:7px 9px;background:transparent}
  button svg{height:19px;width:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}
  #play{background:var(--fg);color:#15161b;border-radius:100px;width:37px;height:37px}#play:hover{background:var(--key)}
  #play svg{fill:currentColor;stroke:none} [data-playing=false] .pause,[data-playing=true] .play{display:none}
  #time,#counter,.position{font:13px ui-monospace,monospace;white-space:nowrap;font-variant-numeric:tabular-nums}
  #counter,.position{color:var(--muted);font-size:12px}
  aside{display:flex;flex-direction:column;gap:20px;padding:20px}
  h2{font-size:15px;font-weight:650;letter-spacing:-.02em}
  aside>.row{justify-content:space-between}
  #controls{display:grid;gap:16px}
  label{gap:8px;justify-content:space-between;color:var(--muted);font-size:13px}
  label.caption{flex-direction:column;align-items:start} textarea,input[type=number],select{color:var(--fg);border:1px solid #393a40;background:#131418;border-radius:8px;padding:10px}
  textarea{resize:vertical;width:100%;min-height:68px;line-height:1.55;font-size:14px}
  select,input[type=number]{width:120px}input[type=number]{font-variant-numeric:tabular-nums}
  #hint{margin-top:auto;padding-top:16px;border-top:1px solid var(--edge)}
  section{margin-top:24px}#shots{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
  #shots button{font-size:13px;background:#1e1f24;color:#dddfe6;padding:10px 14px;text-align:left}
  #shots button[aria-pressed=true]{background:#342e4f;color:#d7ccff}
  #shots button:hover{background:#3b3b44}
  #shots button[aria-pressed=true] .position{color:#c8bbff}
  #problem,#warnings{color:#ffc999;margin-top:10px;white-space:pre-line}
  @media(max-width:960px){.workspace{grid-template-columns:1fr;gap:12px}.stage{height:clamp(290px,52vh,560px)}
    #controls{grid-template-columns:2fr 1fr}.caption{grid-row:span 3}#hint{padding:0;border:none}aside{gap:13px}}
  @media(max-width:680px){.stage{height:clamp(190px,52vw,330px)}.portrait .stage,.square .stage{height:min(59vh,530px)}
    main{padding-inline:10px}header{padding:12px 0;gap:7px}header .row{gap:0}header svg{width:21px}
    #save{padding-inline:10px;font-size:12px}.bar{gap:5px;padding:0 7px 10px}.tools{gap:0}
    .tools button,header button{padding:6px}#time{font-size:11px}
    #format,#counter{display:none}#seek{margin:7px 12px;width:calc(100% - 24px)}
    aside{padding:15px}#controls{grid-template-columns:1fr;gap:12px}.caption{grid-row:auto}
    #shots{flex-wrap:nowrap;overflow:auto;padding:2px 0 6px}#shots button{white-space:nowrap}
    section{margin-top:16px}}
  @media(max-width:390px){#fullscreen{display:none}#time{font-size:10px}#hd{font-size:12px}.tools button{padding:5px}}
  `;
  document.head.append(style);
  // This is fixed UI markup only. Product text goes through textContent/value.
  document.querySelector('main')!.innerHTML = `
    <header>
      <svg aria-hidden="true" viewBox="0 0 26 26"><path d="M2 5a2 2 0 0 1 3-1.75l13.5 8a2 2 0 0 1 0 3.5L5 22.75A2 2 0 0 1 2 21Z"/><rect x="22" y="3" width="3" height="20" rx="1.5"/></svg>
      <h1 id="name"></h1><span class="muted" id="format"></span>
      <div class="row" id="actions">
        ${button('undo', t('Undo', '撤销', '元に戻す', 'Rückgängig'), 'M8 4l-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-3')}
        ${button('redo', t('Redo', '重做', 'やり直す', 'Wiederholen'), 'M16 4l5 5-5 5M21 9H10a6 6 0 0 0 0 12h3')}
        <button id="save">${t('Save changes', '保存修改文件', '変更を保存', 'Speichern')}</button>
      </div>
    </header>
    <div class="workspace">
      <article>
        <div class="stage"><canvas aria-label="${t('Video preview', '视频预览', '動画プレビュー', 'Videovorschau')}"></canvas></div>
        <input type="range" id="seek" min="0" step="1" value="0" aria-label="${t('Seek by frame', '按帧定位', 'フレーム単位で移動', 'Bild auswählen')}">
        <div class="bar">
          <div class="tools">
            ${button('prev', t('Previous frame', '上一帧', '前のフレーム', 'Vorheriges Bild'), 'M5 5v14M18 5L8 12l10 7Z')}
            <button id="play" data-playing="false">
              <svg class="play" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3L21 12 6 21Z"/></svg>
              <svg class="pause" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg>
            </button>
            ${button('next', t('Next frame', '下一帧', '次のフレーム', 'Nächstes Bild'), 'M19 5v14M6 5l10 7-10 7Z')}
          </div>
          <span id="time"></span><span id="counter"></span>
          <div class="tools">
            ${button('mute', t('Mute', '静音', 'ミュート', 'Stummschalten'), 'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 5q6 7 0 14')}
            <button id="hd"></button>
            ${button('fullscreen', t('Full screen', '全屏', '全画面', 'Vollbild'), 'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5')}
          </div>
        </div>
      </article>
      <aside>
        <div class="row"><h2 id="step"></h2><span id="zoom" class="position"></span></div>
        <div id="controls">
          <label class="caption">${t('Caption', '字幕', '字幕', 'Untertitel')}<textarea id="caption" rows="3" maxlength="160" placeholder="${t('Add a caption', '添加步骤字幕', '字幕を追加', 'Untertitel hinzufügen')}"></textarea></label>
          <label>${t('Camera', '镜头', 'カメラ', 'Kamera')}<select id="camera"></select></label>
          <label>${t('Hold (seconds)', '停留（秒）', '静止時間（秒）', 'Haltedauer (s)')}<input id="hold" min="0" max="60" step="0.1" type="number"></label>
          <button id="plus">${t('Hold +1 second', '停留 +1 秒', '1 秒延長', '+1 Sekunde')}</button>
        </div>
        <p id="card"></p>
        <small id="hint"></small>
      </aside>
    </div>
    <section><h2>${t('Camera moves', '镜头导航', 'カメラワーク', 'Kamerafahrten')}</h2><div id="shots"></div></section>
    <p role="alert" id="problem"></p><p id="warnings"></p>`;
}
