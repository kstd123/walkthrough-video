import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import { studioPlan } from '../packages/cli/src/studio/director.ts';
import { sensitive } from '../packages/cli/src/mobile/plan.ts';
import { parse } from '../packages/cli/src/main.ts';

function project(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-tutorial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function write(file: string, value: string) {
    const abs = path.join(dir, file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, value);
    return abs;
  }
  const plan = (task: string, ...args: string[]) =>
    prepareStudio(parse(['studio', 'plan', 'tutorial', task, '--source', dir, ...args])).jobs[0];
  return { write, dir, plan };
}

test('Android test fixtures cannot trigger a prewritten form while typed resource evidence stays available', (t) => {
  const { write, plan, dir } = project(t);
  const main = (file: string, body: string) => write('library/src/main/' + file, body);
  main('java/ArticleActivity.kt', 'onFeedback = { FeedbackActivity.createIntent(context) }');
  main(
    'java/ArticleScreen.kt',
    'Text(R.string.article_title)\nlabel = if (owned) R.string.edit else R.string.reply\nonFeedback()',
  );
  main(
    'java/FeedbackActivity.kt',
    'class FeedbackActivity : BaseActivity() { fun result() = call().onSuccess { confirm() } }',
  );
  main(
    'java/BaseActivity.kt',
    'ResponseFormBinding.inflate(layoutInflater)\nsendNow.setOnClickListener { run() }\nlauncher.launch(Intent(this, ReceiptActivity::class.java))\ngetString(R.string.info)\ngetString(R.string.optional)',
  );
  main(
    'java/ReceiptActivity.kt',
    'ReceiptBinding.inflate(layoutInflater)\nclose.setOnClickListener { finish() }',
  );
  main(
    'res/layout/response_form.xml',
    '<TextView android:text="@string/heading"/><TextView android:text="@string/choose"/><EditText android:hint="@string/description"/><Button android:id="@+id/send_now" android:text="@string/send"/>',
  );
  main(
    'res/layout/receipt.xml',
    '<TextView android:text="@string/thanks"/><TextView android:text="@string/status"/><Button android:id="@+id/close" android:text="@string/back"/>',
  );
  main('res/values/colors.xml', '<resources><color name="description">@color/gray</color></resources>');
  main(
    'res/values/strings.xml',
    '<resources>\n' +
      Object.entries({
        description: 'What did you think?',
        article_title: 'Article',
        reply: 'Feedback',
        edit: 'Edit',
        heading: 'Your opinion',
        choose: 'Pick a tag',
        info: 'Details',
        optional: 'Optional',
        send: 'Submit',
        thanks: 'Much appreciated',
        status: 'We read every response',
        back: 'Back',
      })
        .map(([k, v]) => '<string name="' + k + '">' + v + '</string>')
        .join('\n') +
      '\n</resources>',
  );
  const script = 'library/src/androidTest/java/ArticleTest.kt';
  const assertions = [
    'waitForComposeText("Article")',
    'openMenu("Feedback").perform(click())',
    'assertResumedActivity(FeedbackActivity::class.java.name)',
    'onView(withText("Your opinion"))',
    'onView(withId(R.id.send_now)).check(matches(not(isEnabled())))',
    'onView(withText("Great")).check(matches(isDisplayed()))',
    'onView(withText("Great")).perform(click())',
    'onView(withText("Great")).check(matches(isSelected()))',
    'onView(withId(R.id.send_now)).check(matches(isEnabled()))',
    'onView(withId(R.id.send_now)).perform(click())',
    'onView(withText("Much appreciated"))',
    'onView(withId(R.id.close)).perform(click())',
    'waitForComposeText("Article")',
  ].join('\n');
  write(script, assertions);
  // A UI test, a conditional menu and resources alone must never select a
  // prewritten product story or supply invented control positions.
  const inspect = () =>
    prepareStudio(parse(['studio', 'inspect', 'tutorial', 'Article feedback tutorial', '--source', dir]))
      .jobs[0];
  const { evidence } = inspect();
  assert.equal(evidence.scope, 'directory');
  assert.equal(evidence.sourceCount, 10);
  assert.ok(evidence.controls.some((u: { text: string }) => u.text === 'What did you think?'));
  assert.ok(!JSON.stringify(evidence.controls).includes('@color'));
  assert.ok(sensitive.test('Submit'));
  assert.doesNotThrow(() =>
    prepareStudio(parse(['studio', 'inspect', 'tutorial', '演示提交 Submit', '--source', dir])),
  );
  assert.throws(
    () => prepareStudio(parse(['studio', 'inspect', 'tutorial', 'Submit user@example.org', '--source', dir])),
    /non-sensitive/,
  );
  assert.match(evidence.next, /--recipe/);
  assert.throws(() => plan('Article feedback tutorial'), /--recipe/);
  assert.throws(() => plan('Feedback on comment'), /--recipe/);
  write(script, assertions.replace('withText("Much appreciated")', 'withText("Try later")'));
  assert.notEqual(inspect().evidence.digest, evidence.digest);
  assert.throws(() => plan('Article feedback tutorial'), /--recipe/);
});

test('an exact SwiftUI hierarchy alone never triggers a product-specific story', (t) => {
  const { plan, write, dir } = project(t);
  write(
    'ArtView.swift',
    'struct ArtView: View { LazyVGrid(columns: [GridItem(),GridItem()]) { ForEach(photos) { photo in CardView(photo) { picked = photo } } }.navigationTitle("Pictures").sheet(item: $picked) { image in ZoomView(image) } }',
  );
  write('CardView.swift', 'struct CardView: View { Button(action: onTap) { Image(systemName: "photo") } }');
  write(
    'ZoomView.swift',
    [
      'struct ZoomView: View {',
      'Button { choosing = true } label: { Image(systemName: "ellipsis") }',
      '.sheet(isPresented: $sending) { SendView(activityItems: [image]) }',
      '.confirmationDialog("Options", isPresented: $choosing) {',
      ' Button("Send picture") { sending = true }',
      ' Button("Return", role: .cancel) {',
      ' }',
      ' }',
      '}',
    ].join('\n'),
  );
  write(
    'SendView.swift',
    'struct SendView: UIViewControllerRepresentable { UIActivityViewController(activityItems: items, applicationActivities: nil) }',
  );
  assert.throws(() => plan('Share picture'), /--recipe/);
  const inspect = () =>
    prepareStudio(parse(['studio', 'inspect', 'tutorial', 'Share picture', '--source', dir])).jobs[0];
  const initial = inspect();
  assert.ok(initial.evidence.sources.includes('ZoomView.swift'));
  assert.equal(initial.scenes.length, 0);
  assert.throws(() => plan('Share picture', '--aspect', '16:9'), /portrait/);
  write('SendView.swift', 'struct SendView: View {}');
  assert.notEqual(inspect().evidence.digest, initial.evidence.digest);
  assert.throws(() => plan('Share picture'), /--recipe/);
});

test('large native projects can still be inspected and linked by the host without collecting every file', (t) => {
  const { write, dir, plan } = project(t);
  for (let i = 0; i < 165; i++) write('View' + i + '.swift', 'struct V' + i + ' {}');
  const file = 'Zipper.swift';
  const labels = ['Unfold', 'Stretch', 'Bind', 'Check', 'Complete', 'Closed'];
  const script = labels.map((label, i) => 'Button("' + label + '") { move(' + i + ') }').join('\n');
  write(file, script);
  const opts = parse(['studio', 'inspect', 'tutorial', 'Zipper', '--source', dir]);
  const { evidence } = prepareStudio(opts).jobs[0];
  assert.equal(evidence.needsDirection, true);
  assert.match(evidence.reason, /Large change/);
  assert.equal(evidence.sourceCount, 166);
  assert.equal(evidence.sources.length, 150);
  assert.equal(evidence.sources[0], file);
  const refs = Object.fromEntries(labels.map((text, i) => ['c' + i, { file, line: i + 1, text }]));
  const pages = Object.fromEntries(
    labels.map((_, i) => [
      'p' + i,
      [{ ref: 'c' + i, box: [16, i % 2 ? 732 : 125, 200, 24], ink: '#2142ab', size: 24, target: 'hit' }],
    ]),
  );
  const steps = labels.slice(0, -1).map((title, i) => ({
    via: { file, line: i + 1 },
    action: 'hit',
    title,
    to: 'p' + (i + 1),
    feedback: 'c' + (i + 1),
    guide: {
      hint: 'Tap ' + title,
      motion: i % 2 ? 'sheet' : 'push',
      ...(i === 2 ? { note: 'Inspect the result before continuing' } : {}),
    },
  }));
  const r = {
    version: 1,
    platform: 'ios',
    digest: evidence.digest,
    brand: 'Zipper',
    accent: '#122355',
    start: 'p0',
    refs,
    pages,
    steps,
  };
  const { scenes } = plan('Zipper', '--recipe', write('r.json', JSON.stringify(r)));
  assert.deepEqual(
    scenes.map((s) => s.result),
    labels.slice(1),
  );
  for (const fps of [30, 60]) {
    const p = studioPlan(scenes, 1080, 1920, fps);
    assert.equal(p.sounds.length, 5);
    for (const { scene, hit, first } of p.studio!.shots) {
      assert.deepEqual(
        p.frames[hit - Math.round(0.4 * fps)].camera,
        p.frames[hit + Math.ceil((scene.durationMs / 1000 + 0.58) * fps)].camera,
      );
      if (first) assert.deepEqual(p.frames[first - 1].camera, p.frames[first].camera);
    }
  }
});

test('Host pages bind visible feedback to a snapshot, reject stale, disabled, ungrounded and executable data', (t) => {
  const { write, dir, plan } = project(t);
  const file = 'Tracks.swift';
  const text = 'Button("Start") { running = true }\nText("Running")';
  write(file, text);
  const inspect = prepareStudio(parse(['studio', 'inspect', 'tutorial', 'Start timer', '--source', dir]))
    .jobs[0];
  const r = {
    version: 1,
    platform: 'ios',
    digest: inspect.evidence.digest,
    brand: 'Timer',
    accent: '#122355',
    start: 'idle',
    refs: { go: { file, line: 1, text: 'Start' }, now: { file, line: 2, text: 'Running' } },
    pages: {
      idle: [{ ref: 'go', box: [15, 160, 180, 22], ink: '#2142ab', size: 22, target: 'go', disabled: false }],
      active: [{ ref: 'now', box: [20, 110, 200, 24], ink: '#232323', size: 24 }],
    },
    steps: [
      {
        via: { file, line: 1 },
        action: 'go',
        title: 'Start',
        to: 'active',
        feedback: 'now',
        guide: { hint: 'Tap Start', motion: 'push' },
      },
    ],
  };
  const run = (recipe: unknown) => plan('Start timer', '--recipe', write('r.json', JSON.stringify(recipe)));
  assert.equal(run(r).evidence.method, 'agent-recipe');
  assert.throws(() => run({ ...r, script: 'x' }), /unknown field/);
  r.pages.idle[0].disabled = true;
  assert.throws(() => run(r), /disabled/);
  r.pages.idle[0].disabled = false;
  r.refs.now.text = 'Wrong';
  assert.throws(() => run(r), /visible label/);
  r.refs.now.text = 'Running';
  r.steps[0].feedback = 'go';
  assert.throws(() => run(r), /newly visible/);
  write(file, text + '\n');
  assert.throws(() => run(r), /digest/);
});
