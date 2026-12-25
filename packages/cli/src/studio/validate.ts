import { sensitive, platformOf } from '../mobile/plan.ts';
import { graphics, type Scene, type Layer, type Rect } from './scene.ts';

function expect(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error('Invalid Studio scene: ' + message);
}
function fields(v: unknown, names: string[]): asserts v is Record<string, unknown> {
  expect(
    v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype,
    'expected an object',
  );
  expect(
    Object.keys(v).every((k) => names.includes(k)),
    'unknown field',
  );
}
function range(n: unknown, min: number, max: number): asserts n is number {
  expect(
    typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max,
    'number outside ' + min + '…' + max,
  );
}
// Live workflows also prohibit action verbs. In a passive rendering only
// sensitive data and risky requests are filtered, independently of UI wording.
const protectedCopy =
  /pass ?(?:word|code)|secret|authorization|token|card ?number|pin ?code|one.time|验证码|密码|口令|银行卡|支付|充值|下单|购买|清除|转账|sign.?in|log.?in|register|allow permission|place.?order|confirm.?order|transfer.?money|登录|注册|api.?key|\botp\b|e.?mail:|[\w.+-]+@[\w.-]+\.\w{2,}|(?:\d[ -]?){9}/i;
function safeCopy(v: unknown, limit: number, deny: RegExp): asserts v is string {
  expect(typeof v === 'string' && v.trim() && v.length <= limit, 'invalid label');
  const normalized = v.normalize('NFKC');
  expect(
    !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]|(?:https?|file|data|javascript):/iu.test(
      normalized,
    ) && !deny.test(normalized),
    'use short, non-sensitive plain demo copy',
  );
}
function color(v: unknown) {
  expect(typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v), 'expected #RRGGBB');
}
function rect(v: unknown, w: number, h: number, baseline = false): asserts v is Rect {
  expect(Array.isArray(v) && v.length === 4, 'expected [x,y,width,height]');
  const [x, y, width, height] = v;
  range(width, 1, w);
  range(height, 1, h);
  range(x, 0, w - width + 0.001);
  range(y, baseline ? height * 0.7 : 0, h - (baseline ? 0 : height) + 0.001);
}

export function plain(v: unknown, limit = 160): asserts v is string {
  safeCopy(v, limit, sensitive);
}
export function caption(v: unknown, limit = 160): asserts v is string {
  safeCopy(v, limit, protectedCopy);
}

// Parse a deliberately bounded subset of SVG path data before passing
// it to Path2D. No markup, CSS references, transforms, scientific notation
// or implicit command guessing outside SVG's repeated coordinate groups.
function geometry(value: unknown) {
  expect(typeof value === 'string' && value.length <= 4096 && /^\s*[Mm]/.test(value), 'invalid path');
  const arity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const token = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+))/y;
  const whitespace = /[ \t\r\n]/;
  let index = 0,
    count = 0,
    cmd = '',
    used = 0,
    draws = false;
  const complete = () => !cmd || cmd === 'Z' || (used > 0 && used % arity[cmd] === 0);
  while (index < value.length) {
    if (whitespace.test(value[index])) {
      index++;
      continue;
    }
    const comma = value[index] === ',';
    if (comma) {
      expect(used > 0, 'unexpected comma in path');
      index++;
      while (index < value.length && whitespace.test(value[index])) index++;
    }
    token.lastIndex = index;
    const match = token.exec(value);
    expect(match && ++count <= 1024, 'invalid path token');
    index = token.lastIndex;
    if (match[1]) {
      expect(!comma && complete(), 'incomplete path command');
      cmd = match[1].toUpperCase();
      used = 0;
      continue;
    }
    expect(cmd && cmd !== 'Z', 'expected a path command');
    const n = Number(match[2]);
    expect(Math.abs(n) <= 1024, 'path outside drawing limits');
    if (cmd === 'A') {
      const arg = used % 7;
      if (arg < 2) expect(n >= 0, 'negative arc radius');
      if (arg === 3 || arg === 4) expect(/^[01]$/.test(match[2]), 'invalid arc flag');
    }
    used++;
    if (cmd !== 'M' || used > 2) draws = true;
  }
  expect(complete() && draws, 'empty or incomplete path');
}
function layer(v: unknown, w: number, h: number, tutorial = false): asserts v is Layer {
  fields(v, [
    'box',
    'ink',
    'radius',
    'text',
    'size',
    'weight',
    'center',
    'symbol',
    'to',
    'alpha',
    'phase',
    'path',
    'stroke',
    'graphic',
    'raster',
  ]);
  if (v.path !== undefined) {
    expect(
      [v.text, v.symbol, v.graphic, v.raster].every((x) => x === undefined),
      'conflicting path content',
    );
    geometry(v.path);
    if (v.stroke !== undefined) range(v.stroke, 0.1, 24);
  } else expect(v.stroke === undefined, 'stroke requires a path');
  if (v.graphic !== undefined || v.raster !== undefined) {
    expect(tutorial && !v.text && !v.symbol, 'tutorial graphic expected');
    if (v.graphic !== undefined)
      expect((graphics as readonly unknown[]).includes(v.graphic) && !v.raster, 'unknown graphic');
    else {
      const r = v.raster;
      fields(r, ['w', 'h', 'rgba']);
      range(r.w, 1, 1024);
      range(r.h, 1, 1024);
      expect(
        Number.isInteger(r.w) &&
          Number.isInteger(r.h) &&
          typeof r.rgba === 'string' &&
          r.rgba.length === Math.ceil((r.w * r.h * 4) / 3) * 4 &&
          (r.rgba.endsWith('==') ? 2 : r.rgba.endsWith('=') ? 1 : 0) ===
            (r.rgba.length * 3) / 4 - r.w * r.h * 4 &&
          /^[a-zA-Z0-9+/]+={0,2}$/.test(r.rgba),
        'invalid bitmap',
      );
    }
  }
  const text = v.text !== undefined;
  rect(v.box, w, h, text);
  color(v.ink);
  if (v.radius !== undefined) range(v.radius, 0, Math.max(w, h));
  if (v.alpha !== undefined) range(v.alpha, 0, 1);
  if (v.phase !== undefined) expect(v.phase === 'before' || v.phase === 'after', 'invalid phase');
  if (text) {
    if (tutorial)
      expect(!/^@(?:string|color|drawable|dimen|style)\//.test(String(v.text)), 'unresolved resource');
    if (tutorial) caption(v.text, 160);
    else plain(v.text);
    expect(v.symbol === undefined, 'choose either text or symbol');
    range(v.size, 8, 100);
    if (v.weight !== undefined) range(v.weight, 100, 900);
    if (v.center !== undefined) expect(typeof v.center === 'boolean', 'invalid alignment');
  } else
    expect(v.size === undefined && v.weight === undefined && v.center === undefined, 'unexpected text style');
  if (v.symbol !== undefined)
    expect(
      typeof v.symbol === 'string' &&
        [
          'circle.hexagongrid.fill',
          'sun.max.fill',
          'folder.fill',
          'leaf.fill',
          'paperplane.fill',
          'camera.fill',
          'arrow',
          'chevron',
          'check',
          'home',
          'map',
          'play',
          'bell',
          'person',
          'moon',
          'sun',
          'system',
          'help',
          'info',
          'text',
          'restore',
          'refresh',
          'trash',
          'globe',
          'pin',
        ].includes(v.symbol),
      'unsupported vector symbol',
    );
  if (v.to !== undefined) {
    fields(v.to, ['dx', 'dy', 'alpha', 'ink']);
    const { dx = 0, dy = 0, alpha, ink } = v.to;
    range(dx, -w, w);
    range(dy, -h, h);
    if (alpha !== undefined) range(alpha, 0, 1);
    if (ink !== undefined) color(ink);
    const [x, y, width, height] = v.box;
    rect([x + dx, y + dy, width, height], w, h, text);
  }
}

function validate(v: unknown): asserts v is Scene {
  fields(v, [
    'version',
    'guide',
    'platform',
    'width',
    'height',
    'paper',
    'accent',
    'brand',
    'brandMark',
    'title',
    'result',
    'action',
    'feedback',
    'verifyFeedback',
    'durationMs',
    'layers',
  ]);
  expect(v.version === 1, 'expected version 1');
  platformOf(v.platform);
  range(v.width, 320, 520);
  range(v.height, v.width * 1.7, v.width * 2.35);
  color(v.paper);
  color(v.accent);
  plain(v.brand, 36);
  if (v.guide !== undefined) {
    const g = v.guide;
    fields(g, ['hint', 'motion', 'note', 'ending', 'summary', 'intro', 'lead']);
    expect(
      ['crossfade', 'push', 'pop', 'sheet', 'popup'].includes(String(g.motion)) &&
        typeof g.motion === 'string',
      'unsupported movement',
    );
    caption(g.hint, 80);
    for (const k of ['note', 'ending', 'summary', 'intro', 'lead']) if (g[k] !== undefined) caption(g[k], 80);
    caption(v.title, 52);
    caption(v.result, 52);
  } else {
    plain(v.title, 52);
    plain(v.result, 52);
  }
  if (v.brandMark !== undefined) expect(typeof v.brandMark === 'boolean', 'invalid brand mark');
  range(v.durationMs, 100, 1600);
  if (v.verifyFeedback !== undefined)
    expect(v.verifyFeedback === true && v.guide && v.feedback, 'expected tutorial feedback region');
  if (v.feedback !== undefined) rect(v.feedback, v.width, v.height);
  rect(v.action, v.width, v.height);
  const [x, y, w, h] = v.action;
  expect(w >= 12 && h >= 12 && y >= 48 && y + h <= v.height - 16, 'action outside visible area');
  expect(Array.isArray(v.layers) && v.layers.length > 0 && v.layers.length <= 256, 'expected 1–256 layers');
  for (const l of v.layers) layer(l, v.width, v.height, !!v.guide);
  const ls = v.layers as Layer[];
  expect(
    ls.some(
      (l) =>
        l.phase !== 'after' &&
        (l.alpha ?? 1) > 0 &&
        l.box[0] < x + w &&
        l.box[0] + l.box[2] > x &&
        l.box[1] - (l.text ? l.box[3] : 0) < y + h &&
        l.box[1] + (l.text ? 0 : l.box[3]) > y,
    ),
    'no layer at tap target',
  );
  expect(
    ls.some(
      (l) =>
        (l.phase === 'after' && (l.alpha ?? 1) > 0) ||
        (l.to &&
          (l.to.dx ||
            l.to.dy ||
            (l.to.ink !== undefined && l.to.ink !== l.ink) ||
            (l.to.alpha !== undefined && l.to.alpha !== (l.alpha ?? 1)))),
    ),
    'missing visible change',
  );
}
export function scenes(input: unknown): Scene[] {
  const all = Array.isArray(input) ? input : [input];
  expect(all.length > 0 && all.length <= 6, 'expected 1–6 scenes');
  for (const s of all) validate(s);
  expect(
    all.every((s) => s.platform === all[0].platform && s.brand === all[0].brand),
    'use one platform and product per film',
  );
  expect(
    all.every((s) => !!s.guide === !!all[0].guide),
    'mixed film types',
  );
  return all;
}
