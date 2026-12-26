import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { unsafeAction } from '../safety.mjs';
import { type Options, type Box, read, hash } from '../common.ts';

export type Platform = 'ios' | 'android';
export type Action = 'tap' | 'type' | 'swipe';
export type Instruction = {
  action: Action;
  target: string;
  expect: string;
  text?: string;
  direction?: 'left' | 'right' | 'up' | 'down';
  caption?: string;
};
export type Story = { title: string; steps: Instruction[]; masks: Box[] };
export type Evidence = {
  file: string;
  line: number;
  selector: string;
  kind: 'control' | 'result' | 'unknown';
  score: number;
  label?: string;
  matched?: boolean;
  conditional?: boolean;
};
export type Proposal = {
  scope: string;
  revision?: string;
  baseRevision?: string;
  diffHash?: string;
  platform: Platform;
  candidates: Evidence[];
  story?: Story;
  needsReview: boolean;
  reason?: string;
};
const extensions = /\.(swift|m|mm|kt|java|xml|dart|jsx|tsx|js)$/i;
const excluded =
  /(?:^|\/)(?:\.git|tests?|__tests__|androidTest|testFixtures|build|Pods|node_modules|vendor|generated|dist|DerivedData|[^/]+Tests)\/|(?:Tests?|Spec|UITests|\.generated)\.(?:swift|kt|java|tsx?|jsx?|m|mm|dart)$/i;
// Passive Studio captions can describe a submission. A live action must
// never submit a form, even if that verb appears only in an accessible label.
export const protectedCopy =
  /pass ?(?:word|code|wort)|kennwort|geheimnis|anmelden|einloggen|registrieren|bestätigungscode|kartennummer|überweisung|パスワード|暗証番号|認証コード|確認コード|カード番号|ログイン|サインイン|会員登録|振込|決済|secret|authorization|token|card ?number|pin ?code|one.time|验证码|密码|口令|银行卡|支付|充值|下单|购买|清除|转账|sign.?in|log.?in|register|allow permission|place.?order|confirm.?order|transfer.?money|登录|注册|api.?key|\botp\b|e.?mail:|[\w.+-]+@[\w.-]+\.\w{2,}|(?:\d[ -]?){9}/i;
export const sensitive = new RegExp(protectedCopy.source + '|submit|提交|absenden|abschicken|送信', 'i');
const hidden = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u;
export function risky(...args: string[]) {
  const normalized = args
    .join(' ')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\ufeff]/g, '');
  return unsafeAction(normalized) || sensitive.test(normalized.replace(/[_-]+/g, ' '));
}
export function platformOf(value: unknown): Platform {
  if (value !== 'ios' && value !== 'android') throw Error('Select --platform ios or android');
  return value;
}
function line(value: unknown, n = 96): string {
  if (typeof value !== 'string' || !value.trim() || value.length > n || hidden.test(value))
    throw Error('Invalid or missing mobile text');
  return value.trim();
}
export function selector(input: unknown) {
  const value = line(input);
  if (!/^(?:id|text):\S/.test(value) || risky(value))
    throw Error('Expected safe exact id: or text: selector');
  return value;
}
function keys(input: Options, allowed: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  )
    throw Error('Unknown mobile plan field');
}
function caption(value: unknown) {
  const text = line(value);
  if (risky(text)) throw Error('Use non-sensitive demo captions');
  return text;
}
export function story(input: Options): Story {
  keys(input, ['title', 'steps', 'masks']);
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 12)
    throw Error('Use 1 to 12 mobile steps');
  const steps = input.steps.map((s: Options): Instruction => {
    keys(s, ['action', 'target', 'expect', 'text', 'direction', 'caption']);
    if (!['tap', 'swipe', 'type'].includes(s.action)) throw Error('Unsupported mobile action');
    const target = selector(s.target),
      expect = selector(s.expect);
    if (target === expect) throw Error('Specify a new result, distinct from the target');
    const step: Instruction = { action: s.action, target, expect };
    if (s.caption !== undefined) step.caption = caption(s.caption);
    if (s.action === 'swipe') {
      if (!['left', 'right', 'up', 'down'].includes(s.direction)) throw Error('Invalid swipe direction');
      step.direction = s.direction;
    } else if (s.direction !== undefined) throw Error('Unexpected swipe direction');
    if (s.action === 'type') {
      // Keep the input alphabet identical for both drivers. No shell syntax.
      step.text = line(s.text, 40);
      if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(step.text) || risky(step.text))
        throw Error('Use a short non-sensitive test value');
    } else if (s.text !== undefined) throw Error('Unexpected input value');
    return step;
  });
  if (input.masks !== undefined && (!Array.isArray(input.masks) || input.masks.length > 24))
    throw Error('Invalid masks');
  const masks = (input.masks || []).map((b: Box) => {
    keys(b, ['x', 'y', 'w', 'h']);
    if (
      ![b.x, b.y, b.w, b.h].every(Number.isFinite) ||
      b.w <= 0 ||
      b.h <= 0 ||
      b.x < 0 ||
      b.y < 0 ||
      b.x + b.w > 1 ||
      b.y + b.h > 1
    )
      throw Error('Masks require normalized rectangles');
    return b;
  });
  return { title: caption(input.title ?? 'App walkthrough'), steps, masks };
}

const maxBytes = 16 * 1024 * 1024;
function eligible(file: string, platform: Platform) {
  if (hidden.test(file) || !extensions.test(file) || excluded.test(file)) return false;
  return !(platform === 'ios' ? /\.(?:xml|kt|java)$/i : /\.(?:swift|mm?)$/i).test(file);
}

// Freeze both ends before reading a diff. Never quietly fall back to the entire codebase.
function collect(opts: Options, platform: Platform) {
  let cwd = fs.realpathSync(path.resolve(opts.repo || '.'));
  const filters: string[] = [];
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.quotepath=off',
        '-c',
        'core.fsmonitor=false',
        '--literal-pathspecs',
        ...filters,
        '-C',
        cwd,
        ...args,
      ],
      {
        timeout: 15000,
        maxBuffer: maxBytes,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
      },
    );
  // Git knows the worktree-relative scope even when Windows exposes the
  // same directory under both an 8.3 alias and a long path.
  const location = git('rev-parse', '--show-toplevel', '--show-prefix');
  const match = /^([^\r\n]+)\r?\n([^\r\n]*)\r?\n$/.exec(location);
  if (!match || !path.isAbsolute(match[1])) throw Error('Invalid Git worktree path');
  const prefix = match[2];
  if (path.isAbsolute(prefix) || prefix.split('/').includes('..'))
    throw Error('Invalid Git worktree prefix');
  cwd = fs.realpathSync(match[1]);
  const paths = prefix ? [prefix] : [];
  if (opts.working) {
    // A worktree comparison can ask a configured clean filter to run. Read
    // names only, then override process and clean drivers for this Git call.
    for (const key of git('config', '--null', '--name-only', '--list').split('\0')) {
      if (/^filter\..+\.(?:clean|process|required)$/i.test(key))
        filters.push('-c', key + '=' + (/\.required$/i.test(key) ? 'false' : ''));
    }
  }
  const ref = (v: string) => {
    if (!/^[a-zA-Z0-9_][\w./~^-]*$/.test(v) || v.includes('..')) throw Error('Invalid revision');
    try {
      return git('rev-parse', '--verify', '--end-of-options', v + '^{commit}').trim();
    } catch {
      throw Error('Missing Git revision. Set an available --base or use --working.');
    }
  };
  const args = [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--no-renames',
    '--ignore-submodules=all',
    '-U16',
  ];
  let scope: string, revision: string | undefined, baseRevision: string;
  if (opts.working || opts.staged) {
    if (opts.staged) args.push('--cached');
    baseRevision = ref('HEAD');
    args.push(baseRevision);
    scope = opts.working ? 'working vs HEAD' : 'staged vs HEAD';
  } else {
    scope = opts.diff ?? (opts.base ?? 'HEAD~1') + '..HEAD';
    const match = /^(.+?)(\.{2,3})([^.].*)$/.exec(scope);
    if (!match) throw Error('Use --diff BASE..HEAD or BASE...HEAD');
    revision = ref(match[3]);
    baseRevision = ref(match[1]);
    if (match[2] === '...') {
      const bases = git('merge-base', '--all', baseRevision, revision).trim().split('\n');
      if (bases.length !== 1) throw Error('Select one explicit merge base');
      baseRevision = bases[0];
    }
    args.push(baseRevision, revision);
  }
  let diff = git(...args, '--', ...paths);
  if (opts.working) {
    for (const name of git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths).split(
      '\0',
    )) {
      if (!eligible(name, platform)) continue;
      const file = path.resolve(cwd, name);
      if (path.relative(cwd, file).startsWith('..')) continue;
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > 1_000_000 || fs.realpathSync(file) !== file) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('\0')) continue;
      diff +=
        '\ndiff --git a/' +
        name +
        ' b/' +
        name +
        '\n+++ b/' +
        name +
        '\n@@ -0,0 +1 @@\n+' +
        content.replaceAll('\n', '\n+') +
        '\n';
      if (diff.length > maxBytes) throw Error('Narrow the working tree selection');
    }
  }
  return { scope, revision, baseRevision, diff };
}

type Row = { number: number; added: boolean; code: string };
type Hunk = { file: string; before: Row[]; after: Row[] };
type Literal = Row & { value: string };
const normalize = (x: string) =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

function* hunks(diff: string, platform: Platform) {
  let file = '',
    oldFile = '',
    lineNo = 0,
    hunk: Hunk | undefined;
  for (const l of diff.split(/\r?\n/)) {
    if (l.startsWith('diff --git ')) {
      if (hunk) yield hunk;
      hunk = undefined;
      file = oldFile = '';
    } else if (!hunk && l.startsWith('--- a/')) {
      oldFile = l.slice(6).split('\t')[0];
    } else if (!hunk && l.startsWith('+++ ')) {
      const name = l.startsWith('+++ b/') ? l.slice(6).split('\t')[0] : oldFile;
      file = eligible(name, platform) ? name : '';
    } else if (l.startsWith('@@ ')) {
      if (hunk) yield hunk;
      hunk = undefined;
      const header = /^@@ -[\d,]+ \+(\d+)/.exec(l);
      if (!file || !header) continue;
      lineNo = Number(header[1]);
      hunk = { file, before: [], after: [] };
    } else if (hunk && /^[ +\-]/.test(l)) {
      const row = { number: lineNo, code: l.slice(1), added: l[0] === '+' };
      if (l[0] !== '+') hunk.before.push(row);
      if (l[0] !== '-') {
        hunk.after.push(row);
        lineNo++;
      }
    }
  }
  if (hunk) yield hunk;
}

// Match structure only. A comment or a string containing e.g. Button("Pay")
// is data, never a declaration. Literal references keep exact file locations.
function tokenize(rows: Row[]) {
  const refs: Literal[] = [];
  let blockEnd = '';
  const source = rows
    .map((row) => {
      const raw = row.code;
      if (raw.length > 4096 || /[\x01\x02]/.test(raw)) return '';
      let code = '';
      for (let i = 0; i < raw.length; ) {
        if (blockEnd) {
          const end = raw.indexOf(blockEnd, i);
          if (end < 0) break;
          i = end + blockEnd.length;
          blockEnd = '';
        } else if (raw.startsWith('//', i)) break;
        else if (raw.startsWith('/*', i)) {
          blockEnd = '*/';
          i += 2;
        } else if (raw.startsWith('<!--', i)) {
          blockEnd = '-->';
          i += 4;
        } else if (raw.startsWith('"""', i)) {
          blockEnd = '"""';
          i += 3;
        } else if (raw.charCodeAt(i) === 96) {
          blockEnd = raw[i++];
        } else if (raw[i] === '"' || raw[i] === "'") {
          const quote = raw[i++],
            start = i;
          while (i < raw.length && raw[i] !== quote) i += raw[i] === '\\' ? 2 : 1;
          if (i >= raw.length) break;
          const value = raw.slice(start, i++);
          code += '\x01' + refs.push({ ...row, value }) + '\x02';
        } else code += raw[i++];
      }
      return code.replace(
        /(<Text\b[^<>]*>)([^<>{}\x01\x02]+)(<\/Text>)/g,
        (_, open, value, end) => open + '\x01' + refs.push({ ...row, value }) + '\x02' + end,
      );
    })
    .join('\n');
  return { source, refs };
}

// Only span one balanced call, lambda or tag. Never join an identifier to a
// different element just because the two appeared on nearby lines.
function balanced(s: string, start: number): number {
  let n = 0;
  const close = s[start] === '(' ? ')' : '}';
  for (let i = start; i < Math.min(s.length, start + 4096); i++) {
    if (s[i] === s[start]) n++;
    else if (s[i] === close && --n === 0) return i + 1;
  }
  return -1;
}

function scan(h: Hunk, task: string, old: Set<string>): Evidence[] {
  const { source: s, refs } = tokenize(h.after);
  const get = (n?: string) => (n ? refs[Number(n) - 1] : undefined);
  const evidence: Evidence[] = [];
  const unsafeSnippet = (code: string) =>
    risky(code) || [...code.matchAll(/\x01(\d+)\x02/g)].some((m) => risky(get(m[1])!.value));
  const add = (control: boolean, text?: Literal, id?: Literal, conditional = false, unsafe = false) => {
    if (unsafe || (!text?.added && !id?.added)) return;
    const label = text?.value.trim();
    const identifier = id?.value.trim().replace(/^@\+?id\//, '');
    const observed = [label, identifier].filter((v): v is string => !!v);
    if (
      observed.some(
        (v) =>
          v.length > 88 ||
          hidden.test(v) ||
          /[\\$<>{}]/.test(v) ||
          risky(v) ||
          !normalize(v) ||
          old.has(normalize(v)),
      )
    )
      return;
    if (identifier && !/^[\p{L}\p{N}_.:/ -]+$/u.test(identifier)) return;
    const useId = !!identifier && id?.added;
    const chosen = useId ? id : text;
    if (!chosen?.added || (!identifier && !label)) return;
    const matched = observed.some((v) => normalize(v).length > 1 && task.includes(normalize(v)));
    const selector = useId ? 'id:' + identifier : 'text:' + label;
    const score = (useId ? 5 : 4) + (matched ? 8 : 0) + (conditional ? 2 : 0);
    evidence.push({
      file: h.file,
      line: chosen.number,
      selector,
      kind: control ? 'control' : 'result',
      score,
      ...(label && useId ? { label } : {}),
      ...(matched ? { matched } : {}),
      ...(conditional ? { conditional } : {}),
    });
  };

  // XML attributes and React Native JSX. testID and label on one control
  // count as one candidate regardless of attribute order or line breaks.
  if (/\.(?:xml|tsx|jsx|js)$/i.test(h.file)) {
    const tags = /<([\w.$]+)\b((?:=>|[^<>]){0,1500}?)>/g;
    let m: RegExpExecArray | null;
    while ((m = tags.exec(s))) {
      const [, name, attrs] = m;
      const control =
        /(?:Button|TouchableOpacity|Pressable)$/.test(name) || /\bon(?:Press|Click)\s*=/.test(attrs);
      if (!control && !/(?:TextView|Text)$/.test(name)) continue;
      const id = get(/(?:android:id|testID)\s*=\s*\{?\s*\x01(\d+)\x02/.exec(attrs)?.[1]);
      let text = get(
        /(?:android:text|title|accessibilityLabel|android:contentDescription)\s*=\s*\{?\s*\x01(\d+)\x02/.exec(
          attrs,
        )?.[1],
      );
      const child = /^\s*(?:<Text\b[^>]*>)?\s*\x01(\d+)\x02\s*<\/Text>/.exec(
        s.slice(tags.lastIndex, tags.lastIndex + 420),
      );
      if (child && !attrs.trimEnd().endsWith('/')) {
        text ??= get(child[1]);
        tags.lastIndex += child[0].length;
      }
      if (text?.value.startsWith('@string/')) text = undefined;
      const shown = get(/android:visibility\s*=\s*\x01(\d+)\x02/.exec(attrs)?.[1]);
      const conditional =
        shown?.value === 'gone' ||
        shown?.value === 'invisible' ||
        /(?:&&|\?)\s*\(?\s*$/.test(s.slice(Math.max(0, m.index - 60), m.index));
      add(control, text, id, conditional, unsafeSnippet(attrs));
    }
  }

  // Declarative views in SwiftUI, Compose and Flutter.
  const calls =
    /\b(Button|TextButton|IconButton|ElevatedButton|OutlinedButton|FilledButton|NavigationLink|Text|Label)\s*([({])/g;
  let m: RegExpExecArray | null;
  while ((m = calls.exec(s))) {
    const start = calls.lastIndex - 1;
    let end = balanced(s, start);
    if (end < 0) continue;
    const action = !['Text', 'Label'].includes(m[1]);
    if (action) {
      for (let i = 0; i < 2; i++) {
        const body = /^\s*(?:label\s*:\s*)?\{/.exec(s.slice(end, end + 60));
        if (!body) break;
        const after = balanced(s, end + body[0].length - 1);
        if (after < 0) break;
        end = after;
      }
    }
    const call = s.slice(start, end);
    let tail = end;
    for (let i = 0; i < 8; i++) {
      const modifier = /^\s*\.\w+\s*[({]/.exec(s.slice(tail, tail + 100));
      if (!modifier) break;
      const next = balanced(s, tail + modifier[0].length - 1);
      if (next < 0 || next - end > 1600) break;
      tail = next;
    }
    const suffix = s.slice(end, tail);
    const text = get(
      /^\(\s*(?:(?:verbatim|text|title)\s*[:=]\s*)?@?\x01(\d+)\x02(?=\s*[,)])/.exec(call)?.[1] ??
        /\b(?:Text|Label)\s*\(\s*(?:text\s*=\s*)?\x01(\d+)\x02(?=\s*[,)])/.exec(call)?.[1] ??
        /\.accessibilityLabel\s*\(\s*\x01(\d+)\x02/.exec(suffix)?.[1],
    );
    const id = get(/\b(?:accessibilityIdentifier|testTag)\s*\(\s*\x01(\d+)\x02/.exec(call + suffix)?.[1]);
    const before = s.slice(Math.max(0, m.index - 200), m.index);
    const conditional = /(?:\bif\b[^\n{}]*\{?|&&|\?)\s*$/.test(before);
    add(
      action || /\.(?:clickable|onTapGesture)\b/.test(suffix),
      text,
      id,
      conditional,
      unsafeSnippet(call + suffix),
    );
    calls.lastIndex = tail;
  }

  // Named imperative widgets. A Java setText call can name either a button
  // or an output label. Bind the receiver to its declaration/listener.
  const controls = new Set<string>(),
    ids = new Map<string, Literal>();
  for (const m of s.matchAll(
    /\b(?:\w*Button)\s+\*?(\w+)\b|\b(\w+)\s*=\s*(?:new\s+)?\w*Button\s*\(|\b(\w+)\s*\.\s*(?:setOnClickListener|addTarget|setTitle)\b/g,
  ))
    controls.add(m[1] || m[2] || m[3]);
  for (const m of s.matchAll(/\b(\w+)\s*\.\s*accessibilityIdentifier\s*=\s*\x01(\d+)\x02/g))
    ids.set(m[1], get(m[2])!);
  const blocked = new Set<string>();
  for (const m of s.matchAll(/\b(\w+)\s*\.\s*(?:setOnClickListener|addTarget)\s*[({]/g)) {
    const end = balanced(s, m.index + m[0].length - 1);
    if (end < 0 || unsafeSnippet(s.slice(m.index, end))) blocked.add(m[1]);
  }
  const assign =
    /\b(\w+)(?:\s*\.\s*|\s+)(setTitle|setText|text|setContentDescription)\s*(?:[(:=])\s*@?\x01(\d+)\x02/g;
  while ((m = assign.exec(s))) {
    const [, name, method, n] = m;
    const control = method === 'setTitle' || controls.has(name);
    const before = s.slice(Math.max(0, m.index - 220), m.index);
    if (/\belse\s*$/.test(before)) continue;
    const conditional =
      /(?:\bif\b[^\n{}]*\{?|(?:setOnClickListener|@IBAction|IBAction|addTarget)\b[^}]{0,180})\s*$/.test(
        before,
      );
    add(control, get(n), ids.get(name), conditional, blocked.has(name) || risky(name));
  }
  return evidence;
}

export function extractMobile(diff: string, platform: Platform, task = '') {
  const chunks = [...hunks(diff, platform)];
  const old = new Set<string>();
  // Count old literals even when a file was moved. A renamed file, changed
  // wrapping or an existing label plus newly added test metadata is not new UI.
  for (const h of chunks) {
    for (const { value } of tokenize(h.before).refs) {
      old.add(normalize(value.replace(/^@\+?id\//, '')));
    }
  }
  const signal = normalize(task);
  const found = chunks.flatMap((h) => scan(h, signal, old));
  return found
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line)
    .slice(0, 80);
}

function unique(items: Evidence[]) {
  const named = items.filter((c) => c.matched);
  if (named.length) return named.length === 1 ? named[0] : undefined;
  return items.length === 1 ? items[0] : undefined;
}

export function propose(
  platform: Platform,
  scope: string,
  candidates: Evidence[],
  revision?: string,
): Proposal {
  const p: Proposal = { platform, scope, candidates, revision, needsReview: true };
  if (candidates.length >= 80) return { ...p, reason: 'Too many changes. Narrow the comparison scope.' };
  const controls = candidates.filter((c) => c.kind === 'control');
  const control = unique(controls);
  if (!control)
    return { ...p, reason: 'No unique action. Inspect the changed UI and provide a reviewed plan.' };
  const results = candidates.filter(
    (c) => c.kind === 'result' && c.file === control.file && c.selector !== control.selector,
  );
  const contextual = results.filter((c) => c.conditional || c.matched);
  const result = unique(contextual.length ? contextual : results);
  if (
    !result ||
    (controls.length > 1 &&
      !result.matched &&
      controls.some((c) => c !== control && c.file === control.file))
  )
    return { ...p, reason: 'A unique new result is required before any input.' };
  const label = control.label || control.selector.slice(control.selector.indexOf(':') + 1);
  const outcome = result.label || (result.selector.startsWith('text:') ? result.selector.slice(5) : '');
  const caption =
    outcome && !outcome.startsWith('@') && label.length + outcome.length <= 42
      ? label + ' → ' + outcome
      : label;
  return {
    ...p,
    needsReview: false,
    story: story({
      title: label,
      steps: [{ action: 'tap', target: control.selector, expect: result.selector, caption }],
    }),
  };
}

const actionStart =
  /^(?:(?:tap|click|open|select|swipe|type|tippe|klicke|öffne|wähle|wische|gib)\s+|点击|点按|打开|选择|向[上下左右]滑动|在.+输入|[^,，、;；]+(?:を(?:タップ|開く|選択|[左右上下]にスワイプ)|に.+を入力))/iu;
const literal = /"[^"]+"|'[^']+'|“[^”]+”|„[^“]+“|「[^」]+」|『[^』]+』/gu;
function unquote(value: string) {
  const text = value.trim();
  return text.match(literal)?.[0] === text ? text.slice(1, -1) : text;
}
function named(value: string) {
  const clean = unquote(value);
  return selector(/^(id|text):/.test(clean) ? clean : 'text:' + clean);
}

const directions: Record<string, Instruction['direction']> = {
  上: 'up', 下: 'down', 左: 'left', 右: 'right',
  oben: 'up', unten: 'down', links: 'left', rechts: 'right',
  up: 'up', down: 'down', left: 'left', right: 'right',
};

// Restrict each clause to one literal navigation command. Bind its target
// by exact text or ID and preserve the displayed language of the app.
function gesture(action: string) {
  const tap = /^(?:(?:tap|click|open|select|öffne|wähle)\s+|(?:tippe|klicke)\s+auf\s+|点击|点按|打开|选择)\s*(.+)$/iu.exec(action)
    || /^(.+?)を(?:タップ|開く|選択)(?:する|して)?$/u.exec(action);
  if (tap) return { target: tap[1] };
  const swipe = /^(?:swipe\s+(left|right|up|down)\s+on\s+|向([上下左右])滑动\s*|wische\s+nach\s+(links|rechts|oben|unten)\s+auf\s+)(.+)$/iu.exec(action);
  if (swipe) return { target: swipe[4], direction: directions[(swipe[1] || swipe[2] || swipe[3]).toLowerCase()] };
  const slide = /^(.+?)を([上下左右])にスワイプ(?:する|して)?$/u.exec(action);
  if (slide) return { target: slide[1], direction: directions[slide[2]] };
  const type = /^type\s+(.+?)\s+into\s+(.+)$/i.exec(action) ||
    /^gib\s+(.+?)\s+in\s+(.+?)\s+ein$/iu.exec(action);
  if (type) return { target: type[2], value: type[1] };
  const enter = /^在\s*(.+?)\s*输入\s*(.+)$/u.exec(action) || /^(.+?)に(.+?)を入力(?:する|して)?$/u.exec(action);
  if (enter) return { target: enter[1], value: enter[2] };
}

// Literal navigation can be described directly. For a sequence like
// "open Inbox, tap Filter, see Unread", the next screen must expose the
// next target. A missing final predicate is never guessed.
function sentence(task: string, title?: string): Story | undefined {
  if (!actionStart.test(task)) return;
  // Hide quoted text during splitting, including delimiters and action words.
  // The control character cannot occur in user input (validated by line()).
  const labels: string[] = [];
  const restore = (v: string) => v.replace(/\x01(\d+)\x01/g, (_, n) => labels[Number(n)]);
  const input = task.replace(literal, (v) => '\x01' + (labels.push(v) - 1) + '\x01').replace(/[。.]$/, '');
  const boundary = /[;；]|[,，、]\s*(?:然后|接着|再|then\s+|(?:und\s+)?dann\s+|次に|続いて)?|然后|接着|再|\bthen\s+|\b(?:und\s+)?dann\s+|次に|続いて/giu;
  const clauses: string[] = [];
  let start = 0;
  for (const split of input.matchAll(boundary)) {
    const next = split.index + split[0].length;
    if (!/[;；]/.test(split[0]) && !actionStart.test(input.slice(next).trimStart())) continue;
    clauses.push(input.slice(start, split.index).trim());
    start = next;
  }
  clauses.push(input.slice(start).trim());
  if (clauses.length > 12) return;
  const steps: Instruction[] = [];
  for (const clause of clauses) {
    const parts = clause.split(/\s*[,，、]\s*(?:then\s+|dann\s+|然后)?(?:(?:show|see|expect|erwarte|sieh|zeige)\s+|显示|看到|出现)\s*/iu);
    if (parts.length === 1) {
      const result = /^(.+?)\s*[,，、]\s*(.+?)(?:が表示される|を確認(?:する)?|が見える)$/u.exec(clause);
      if (result) parts.splice(0, 1, result[1], result[2]);
    }
    if (parts.length > 2) return;
    const parsed = gesture(parts[0]);
    if (!parsed) return;
    const target = named(restore(parsed.target));
    const step: Instruction = {
      action: parsed.direction ? 'swipe' : parsed.value ? 'type' : 'tap',
      target,
      expect: parts[1] ? named(restore(parts[1])) : '',
      caption: target.slice(target.indexOf(':') + 1),
    };
    if (parsed.direction) step.direction = parsed.direction;
    if (parsed.value) step.text = unquote(restore(parsed.value));
    const prev = steps.at(-1);
    if (prev && !prev.expect) prev.expect = target;
    steps.push(step);
  }
  if (!steps.at(-1)?.expect) return;
  return story({ title: title ?? steps[0].caption, steps });
}

// The only candidate in a diff can still be unrelated. Accept a generic
// request or an entire feature name, never just a substring of a longer task.
// More complex phrasing needs a reviewed agent-authored story.
function describesFeature(task: string, candidates: Evidence[], step: Instruction) {
  if (!task) return true;
  const name = task
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(?:(?:please|record|show|demo|demonstrate|the|a|this|new|added|latest)\s+)+/i, '')
    .replace(/^(?:请|录制|演示|展示|这次|本次|刚刚|新增|增加|添加|的|新|一个|一下)+/, '')
    .replace(/(?:功能|特性|变化|改动|变更|\bfeature|\bchanges?)[.!。]?$/i, '')
    .trim();
  if (!name) return true;
  const equivalent = (x: string) => {
    const word = normalize(x);
    const aliases: Record<string, string> = {
      筛选: 'filter',
      搜索: 'search',
      排序: 'sort',
      预览: 'preview',
      设置: 'settings',
      收藏: 'favorites',
      分享: 'share',
      未读: 'unread',
      全部: 'all',
    };
    return Object.hasOwn(aliases, word) ? aliases[word] : word;
  };
  const requested = equivalent(name.replace(/^(?:id|text):/, ''));
  return (
    !!requested &&
    candidates.some(
      (c) =>
        (c.selector === step.target || c.selector === step.expect) &&
        [c.label, c.selector.slice(c.selector.indexOf(':') + 1)].some(
          (v) => v && equivalent(v) === requested,
        ),
    )
  );
}

export function mobilePlan(opts: Options): Proposal {
  const platform = platformOf(opts.platform);
  const scopes = [opts.base, opts.diff, opts.staged, opts.working].filter((v) => v != null && v !== false);
  if (scopes.length > 1) throw Error('Select one Git comparison scope');
  if (
    opts.pr != null ||
    ![opts.base, opts.diff].every((v) => v == null || (typeof v === 'string' && !!v.trim()))
  )
    throw Error('Specify a local, non-empty comparison scope');
  const task = opts.task == null ? '' : line(opts.task, 512);
  if (task && risky(task)) throw Error('Unsafe mobile task');
  if (opts.plan != null) {
    if (
      scopes.length ||
      opts.repo != null ||
      opts.target != null ||
      opts.expect != null ||
      task ||
      opts.title != null
    )
      throw Error('Use a reviewed plan or a Git/target selection, not both');
    const stat = fs.statSync(opts.plan);
    if (!stat.isFile() || stat.size > 65536) throw Error('Expected a small mobile story JSON file');
    let input: Options;
    try {
      input = read(opts.plan);
    } catch {
      throw Error('Invalid mobile plan JSON');
    }
    return { platform, scope: 'reviewed plan', story: story(input), needsReview: false, candidates: [] };
  }
  const direct = (story: Story): Proposal => ({
    platform,
    scope: 'explicit intent',
    story,
    needsReview: false,
    candidates: [],
  });
  if (opts.target != null || opts.expect != null) {
    if (scopes.length || opts.repo != null || task)
      throw Error('Choose direct targets or a task/Git evidence');
    return direct(
      story({
        title: opts.title,
        steps: [{ action: 'tap', target: opts.target, expect: opts.expect, caption: opts.title }],
      }),
    );
  }
  if (task && !opts.repo && !scopes.length && actionStart.test(task)) {
    const script = sentence(task, opts.title);
    return script
      ? direct(script)
      : {
          platform,
          scope: 'explicit intent',
          needsReview: true,
          candidates: [],
          reason: 'Give an exact target and a new visible result for the last action.',
        };
  }
  const { scope, revision, baseRevision, diff } = collect(opts, platform);
  const candidates = extractMobile(diff, platform, task);
  const proposal = propose(platform, scope, candidates, revision);
  // An explicit named intent must agree with the proposed changed feature.
  // Never silently replace an unrelated task with the only changed button.
  if (proposal.story) {
    const single = proposal.story.steps[0];
    const request = actionStart.test(task) ? sentence(task) : undefined;
    const exact = (key: string, want: string) =>
      key === want || candidates.some((c) => c.selector === key && c.label && want === 'text:' + c.label);
    const mismatch = request
      ? request.steps.length !== 1 ||
        request.steps[0].action !== 'tap' ||
        !exact(single.target, request.steps[0].target) ||
        !exact(single.expect, request.steps[0].expect)
      : actionStart.test(task) || !describesFeature(task, candidates, single);
    const quoted = task.match(literal) || [];
    if (
      mismatch ||
      quoted.some((name) => ![single.target, single.expect].some((key) => exact(key, named(name))))
    ) {
      return {
        platform,
        scope,
        revision,
        baseRevision,
        diffHash: hash(diff),
        candidates,
        needsReview: true,
        reason: 'The requested path does not match this Git change. Review a mobile story first.',
      };
    }
  }
  if (proposal.story && opts.title != null) proposal.story.title = caption(opts.title);
  return { ...proposal, baseRevision, diffHash: hash(diff) };
}
